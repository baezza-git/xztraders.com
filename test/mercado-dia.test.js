import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MARKET, dayPrice, marketDay } from '../src/mercado-dia.js';
import { dayBounds } from '../src/dinero.js';

// El mercado de ayer para el informe diario: precio de BTC, ETH y SOL en OKX.
// (Las liquidaciones del mercado se quitaron: el dueño quiere las de sus socios.)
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

  it('todo junto (BTC, ETH, SOL); si OKX falla con una moneda, el resto sale', async () => {
    const candles = { BTC: hourly(48000, 49200), ETH: hourly(1500, 1450) };
    const calls = [];
    const m = await marketDay(range, { fetchImpl: fakeOkx({ candles, calls, fail: new Set(['SOL']) }) });
    assert.deepEqual(m.precios.map((p) => [p.coin, p.cambio]), [['BTC', 2.5], ['ETH', -3.33]]);
    assert.equal(m.fallos, 1);
    assert.deepEqual(MARKET.coins, ['BTC', 'ETH', 'SOL']);
    assert.ok(calls.every((c) => c.path.endsWith('/market/history-candles')), 'ya no pide liquidaciones');
    const down = await marketDay(range, { fetchImpl: () => Promise.reject(new Error('red')) });
    assert.deepEqual([down.precios.length, down.fallos], [0, 3]);
  });
});
