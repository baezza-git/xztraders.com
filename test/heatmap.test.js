import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { buildHeatmap } from '../src/heatmap.js';

const MIN = 60_000;
const candle = (i, o, h, l, c, vol = 1e6) => ({ ts: i * 5 * MIN, o, h, l, c, vol });

describe('mapa de calor de liquidaciones', () => {
  it('pone los largos debajo y los cortos encima del precio, según el apalancamiento', () => {
    const candles = [candle(0, 100, 101, 99, 100), candle(1, 100, 100.5, 99.5, 100), candle(2, 100, 100.4, 99.6, 100)];
    const oi = candles.map((c, i) => ({ ts: c.ts, oi: 1e7 + i * 1e6 }));
    const m = buildHeatmap({ candles, oi }, 200);
    assert.equal(m.price, 100);
    assert.ok(m.summary.longs > 0 && m.summary.shorts > 0);
    assert.ok(m.levels.above.every((l) => l.price > 100 && l.pct > 0));
    assert.ok(m.levels.below.every((l) => l.price < 100 && l.pct < 0));
    // 25x: largos hacia el 96,4 y cortos hacia el 103,6 (el 10x queda fuera del ±8 % del mapa).
    assert.ok(m.levels.below.some((l) => Math.abs(l.price - 96.4) < 0.5));
    assert.ok(m.levels.above.some((l) => Math.abs(l.price - 103.6) < 0.5));
    assert.equal(Buffer.from(m.grid, 'base64').length, m.cols * m.bins);
    // Zonas destacadas: cortos arriba, largos abajo y el imán es una de las dos.
    assert.ok(m.zones.above.price > 100 && m.zones.below.price < 100);
    assert.ok([m.zones.above.price, m.zones.below.price].includes(m.zones.target.price));
    assert.equal(m.zones.target.side, m.zones.target.price > 100 ? 'above' : 'below');
  });

  it('cuando el precio toca un nivel, se liquida y desaparece', () => {
    const base = [candle(0, 100, 100.2, 99.8, 100), candle(1, 100, 100.2, 99.8, 100)];
    const oi = [{ ts: 0, oi: 1e7 }, { ts: 5 * MIN, oi: 2e7 }];
    const before = buildHeatmap({ candles: base, oi }, 200);
    // Caída hasta 98: se liquidan los largos de 100x (≈ 99,4) y siguen los de 10x.
    const after = buildHeatmap({ candles: [...base, candle(2, 100, 100, 98, 98.5)], oi }, 200);
    assert.ok(after.summary.longs < before.summary.longs);
    assert.ok(after.levels.below.length > 0);
  });

  it('la API solo lo da con sesión de socio y solo para las monedas y rangos previstos', async () => {
    resetState();
    const ENV = { SESSION_SECRET: 'x'.repeat(40) };
    const call = (q, token) => handleApi(new Request(`https://xztraders-socios.netlify.app/api/mercado/mapa${q}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), ENV, { fetchImpl: async () => Response.json({ code: '1', msg: 'no' }) });
    assert.equal((await (await call('?moneda=BTC&rango=24h')).json()).code, 'no_session');
    const token = createSession({ uid: 'LBA1', stats: {} }, ENV.SESSION_SECRET, Date.now());
    assert.equal((await call('?moneda=PEPE&rango=24h', token)).status, 400);
    assert.equal((await call('?moneda=BTC&rango=1y', token)).status, 400);
    assert.equal((await call('?moneda=BTC&rango=24h', token)).status, 503); // OKX falla y no hay caché
  });
});
