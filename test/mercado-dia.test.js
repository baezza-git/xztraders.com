import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MARKET, dayLiquidations, dayPrice, marketDay } from '../src/mercado-dia.js';
import { dayBounds } from '../src/dinero.js';

// El mercado de ayer para el informe diario (lo pidió el dueño el
// 29-12-2026): precios y liquidaciones de OKX.
const range = dayBounds('2026-12-28');
const { desde, hasta } = range;
const H = 3_600_000;
const CT = { BTC: '0.01', ETH: '0.1', SOL: '1' };

// OKX falso. liq[coin]: [{ ts, sz, bkPx, posSide }] de más nuevo a más antiguo; candles[coin]: [[ts,o,h,l,c]].
function fakeOkx({ liq = {}, candles = {}, calls = [], fail = new Set() } = {}) {
  return async (url) => {
    const u = new URL(url);
    const p = Object.fromEntries(u.searchParams);
    calls.push({ path: u.pathname, p });
    const coin = (p.instId || p.uly || '').split('-')[0];
    if (fail.has(coin)) return new Response('no', { status: 503 });
    if (u.pathname.endsWith('/public/instruments')) return Response.json({ code: '0', data: [{ instId: p.instId, ctVal: CT[coin] }] });
    if (u.pathname.endsWith('/market/history-candles')) return Response.json({ code: '0', data: (candles[coin] || []).filter((c) => c[0] < Number(p.after)).map((c) => c.map(String)) });
    if (u.pathname.endsWith('/public/liquidation-orders')) {
      const after = Number(p.after);
      const page = (liq[coin] || []).filter((d) => d.ts < after).slice(0, Number(p.limit));
      return Response.json({ code: '0', data: page.length ? [{ instId: `${coin}-USDT-SWAP`, details: page.map((d) => ({ ...d, ts: String(d.ts), sz: String(d.sz), bkPx: String(d.bkPx) })) }] : [] });
    }
    return Response.json({ code: '51000', msg: 'unknown', data: [] });
  };
}
const hourly = (open, close) => Array.from({ length: 24 }, (_, i) => [desde + i * H, i ? open + i : open, open + 500 + i, open - 300, i === 23 ? close : open + i + 1]);

describe('mercado de ayer (OKX)', () => {
  it('precio del día: apertura, cierre, máximo, mínimo y cambio (solo velas del día)', async () => {
    const candles = { BTC: [[desde - H, 1, 99999, 1, 1], ...hourly(48000, 49200), [hasta, 1, 1, 1, 1]] };
    const p = await dayPrice('BTC', range, fakeOkx({ candles }));
    assert.deepEqual(p, { coin: 'BTC', open: 48000, close: 49200, high: 48523, low: 47700, cambio: 2.5 });
  });

  it('liquidaciones: largos y cortos en USD (contratos × tamaño × precio), la mayor, las grandes y por páginas', async () => {
    // 250 liquidaciones de BTC en el día (3 páginas) + una de antes del día y otra de después.
    const list = [{ ts: hasta + 1000, sz: 1e6, bkPx: 50000, posSide: 'long' }];
    for (let i = 0; i < 250; i++) list.push({ ts: hasta - 1000 - i * 60_000, sz: 100, bkPx: 50000, posSide: i % 2 ? 'short' : 'long' }); // 50.000 $ cada una
    list.splice(10, 0, { ts: hasta - 10 * 60_000 - 500, sz: 3000, bkPx: 50000, posSide: 'short' }); // 1,5 M$
    list.push({ ts: desde - 1000, sz: 1e6, bkPx: 50000, posSide: 'short' });
    const calls = [];
    const l = await dayLiquidations('BTC', range, fakeOkx({ liq: { BTC: list }, calls }));
    assert.equal(l.n, 251);
    assert.equal(l.largos, 125 * 50_000);
    assert.equal(l.cortos, 125 * 50_000 + 1_500_000);
    assert.deepEqual([l.mayor.usd, l.mayor.lado, l.grandes, l.completo], [1_500_000, 'corto', 1, true]);
    assert.ok(calls.filter((c) => c.path.endsWith('/liquidation-orders')).length >= 3, 'pide varias páginas');
  });

  it('muchísimas: corta en el tope de páginas y dice que no está completo («al menos»)', async () => {
    const list = Array.from({ length: 500 }, (_, i) => ({ ts: hasta - 1000 - i * 1000, sz: 1, bkPx: 100, posSide: 'long' }));
    const l = await dayLiquidations('SOL', range, fakeOkx({ liq: { SOL: list } }), 2);
    assert.deepEqual([l.n, l.completo], [200, false]);
  });

  it('todo junto (BTC, ETH, SOL); si OKX falla con una moneda, el resto sale', async () => {
    const liq = { BTC: [{ ts: desde + H, sz: 100, bkPx: 50000, posSide: 'long' }], ETH: [{ ts: desde + 2 * H, sz: 30000, bkPx: 1500, posSide: 'short' }] };
    const candles = { BTC: hourly(48000, 49200), ETH: hourly(1500, 1450) };
    const m = await marketDay(range, { fetchImpl: fakeOkx({ liq, candles, fail: new Set(['SOL']) }) });
    assert.deepEqual(m.precios.map((p) => p.coin), ['BTC', 'ETH']);
    assert.deepEqual(m.total, { largos: 50_000, cortos: 4_500_000, total: 4_550_000, n: 2, grandes: 1, completo: true });
    assert.deepEqual([m.mayor.coin, m.mayor.usd], ['ETH', 4_500_000]);
    assert.equal(m.fallos, 2);
    assert.deepEqual(MARKET.coins, ['BTC', 'ETH', 'SOL']);
    const down = await marketDay(range, { fetchImpl: () => Promise.reject(new Error('red')) });
    assert.deepEqual([down.precios.length, down.total, down.mayor], [0, null, null]);
  });
});
