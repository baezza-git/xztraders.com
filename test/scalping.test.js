import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { SCALPING, computeScalping, ema, rma } from '../src/scalping.js';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

// 1.200 velas reales de 1 minuto de BTCUSDT perpetuo (OKX), 25–26 nov 2026.
const candles = JSON.parse(readFileSync(new URL('./fixtures/okx-btc-1m.json', import.meta.url), 'utf8')).map(([t, o, h, l, c, ok]) => ({ t, o, h, l, c, confirmed: ok === 1 }));

// Señales que dio el indicador original (Pine Script) en TradingView con
// OKX:BTCUSDT.P en 1 minuto, en segundos: [inicio de la vela señal, 1 compra / -1 venta].
const TRADINGVIEW = [
  [1795657860, 1], [1795661160, 1], [1795662480, -1], [1795663020, 1], [1795664340, -1], [1795666260, 1], [1795667520, 1],
  [1795669740, -1], [1795672380, -1], [1795675560, -1], [1795678980, 1], [1795683420, 1], [1795685220, -1], [1795686780, 1],
  [1795688820, -1], [1795690320, -1], [1795692960, 1], [1795695660, -1], [1795697460, 1], [1795705080, -1], [1795710480, -1],
  [1795713540, -1],
];

describe('indicador XZ Scalping', () => {
  it('EMA y RMA arrancan con la media simple, como TradingView', () => {
    assert.deepEqual(ema([1, 2, 3, 4], 3), [null, null, 2, 3]);
    assert.deepEqual(rma([3, 3, 3, 6], 3), [null, null, 3, 4]);
  });

  it('da las mismas señales que el indicador en TradingView (velas reales)', () => {
    const r = computeScalping(candles, { ...SCALPING, nOps: 1000 });
    const from = candles[300].t / 1000; // tras las velas de arranque
    const to = candles.at(-2).t / 1000;
    const ours = r.ops.map((o) => [candles[o.desde].t / 1000, o.dir]).filter(([t]) => t >= from && t <= to);
    const tv = TRADINGVIEW.filter(([t]) => t >= from && t <= to);
    assert.ok(tv.length >= 15);
    assert.deepEqual(ours, tv);
  });

  it('TP y SL a ±12 % de ROE con 52x (0,231 % del precio), y una operación a la vez', () => {
    const r = computeScalping(candles, { ...SCALPING, nOps: 1000 });
    for (const o of r.ops) {
      assert.ok(Math.abs(Math.abs(o.tp - o.entrada) / o.entrada - 12 / 52 / 100) < 1e-12);
      assert.ok(Math.abs(Math.abs(o.sl - o.entrada) / o.entrada - 12 / 52 / 100) < 1e-12);
      assert.equal(o.dir === 1 ? o.tp > o.entrada : o.tp < o.entrada, true);
    }
    for (let k = 1; k < r.ops.length; k++) assert.ok(r.ops[k].desde >= r.ops[k - 1].barResultado, 'no se solapan');
    assert.equal(r.stats.total.largos + r.stats.total.cortos, r.ops.filter((o) => o.resultado).length);
  });

  it('si una vela toca TP y SL, cuenta como SL', () => {
    const base = Date.UTC(2026, 10, 25, 10); // miércoles
    const flat = Array.from({ length: 40 }, (_, i) => ({ t: base + i * 60_000, o: 100, h: 100.05, l: 99.95, c: 100, confirmed: true }));
    // Forzamos una operación con un modo que siempre da señal: comprobamos la gestión con computeScalping
    // sobre velas reales y luego con una vela que toca los dos niveles.
    const r = computeScalping(candles, { ...SCALPING, nOps: 1000 });
    const op = r.ops.find((o) => o.resultado);
    const i = op.desde;
    const both = candles.slice(0, i + 1).concat([{ ...candles[i + 1], h: op.entrada * 1.01, l: op.entrada * 0.99 }]);
    const r2 = computeScalping(both, { ...SCALPING, nOps: 1000 });
    assert.equal(r2.ops.at(-1).resultado, 'sl');
    assert.equal(computeScalping(flat).ops.length, 0); // sin volatilidad, sin señales
  });

  it('el fin de semana (hora de Madrid) cambia a modo reversión', () => {
    const at = (iso) => computeScalping([{ t: Date.parse(iso), o: 1, h: 1, l: 1, c: 1, confirmed: true }]).modo;
    assert.equal(at('2026-11-27T22:59:00Z'), 'tendencia'); // viernes 23:59 en Madrid
    assert.equal(at('2026-11-27T23:00:00Z'), 'reversion'); // sábado 00:00 en Madrid
    assert.equal(at('2026-11-29T22:59:00Z'), 'reversion'); // domingo 23:59
    assert.equal(at('2026-11-29T23:00:00Z'), 'tendencia'); // lunes
  });
});

describe('/api/mercado/scalping', () => {
  beforeEach(() => resetState());
  const ENV = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://socios.xztraders.com' };
  const NOW = candles.at(-1).t + 30_000;
  const okx = async (url) => {
    const u = new URL(url);
    const after = Number(u.searchParams.get('after')) || Infinity;
    const list = candles.filter((c) => c.t < after).slice(-300).reverse();
    return Response.json({ code: '0', msg: '', data: list.map((c) => [String(c.t), String(c.o), String(c.h), String(c.l), String(c.c), '0', '0', '0', c.confirmed ? '1' : '0']) });
  };
  const call = (token, query = '?moneda=BTC&tf=1') =>
    handleApi(new Request(`https://xztraders-socios.netlify.app/api/mercado/scalping${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), ENV, { now: NOW, fetchImpl: okx }).then((r) => r.json());
  const token = (deposit) => createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);

  it('pide sesión y el depósito mínimo', async () => {
    assert.deepEqual(await call(null), { ok: false, code: 'no_session' });
    assert.deepEqual(await call(token({ ok: false, amount: 0 })), { ok: false, code: 'no_deposit' });
    assert.equal((await call(token({ ok: true }), '?moneda=PEPE&tf=1')).code, 'bad_request');
  });

  it('da velas, EMAs, cruces y operaciones, sin la lógica', async () => {
    const body = await call(token({ ok: true, amount: 500 }));
    assert.equal(body.ok, true);
    const s = body.scalping;
    assert.equal(s.velas.length, 600);
    assert.equal(s.emaR.length, 600);
    assert.ok(s.cruces.length > 0);
    assert.equal(s.ops.length, 1); // solo la última operación
    assert.deepEqual(Object.keys(s.stats), ['hoy', 'total']);
    assert.equal(s.config.apal, 52);
  });
});
