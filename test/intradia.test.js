import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { INTRADIA, computeIntradia, rsi } from '../src/intradia.js';
import { API_ROUTES, handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

// 1.200 velas reales de 1 hora de BTCUSDT perpetuo (OKX), hasta el 23 dic 2026.
const candles = JSON.parse(readFileSync(new URL('./fixtures/okx-btc-1h.json', import.meta.url), 'utf8')).map(([t, o, h, l, c, v, ok]) => ({ t, o, h, l, c, v, confirmed: ok === 1 }));

// Señales del script original en TradingView (OKX:BTCUSDT.P, 1 h) en esas
// mismas horas, en segundos: [inicio de la vela señal, 1 LONG / -1 SHORT].
const T0 = 1794441600;
const TRADINGVIEW = [[123, 1], [135, -1], [184, -1], [249, 1], [375, -1], [458, 1], [586, 1], [639, -1], [974, 1]].map(([k, d]) => [T0 + k * 3600, d]);

describe('indicador XZ Señales (Intradía 1H)', () => {
  it('RSI como ta.rsi', () => {
    const r = rsi([1, 2, 3, 2, 3], 2);
    assert.equal(r[0], null);
    assert.equal(r[1], null);
    assert.equal(r[2], 100); // solo subidas
    assert.ok(r[3] > 0 && r[3] < 100);
  });

  it('da las mismas señales que el script en TradingView (velas reales)', () => {
    const r = computeIntradia(candles);
    const ours = r.senales.map((s) => [candles[s.i].t / 1000, s.dir]).filter(([t]) => t >= T0);
    assert.deepEqual(ours, TRADINGVIEW);
  });

  it('TP1 = SL = 1,5 ATR, TP2 al doble y el check del que toca antes', () => {
    const r = computeIntradia(candles);
    for (const o of r.ops) {
      assert.ok(Math.abs(Math.abs(o.tp - o.entrada) - Math.abs(o.entrada - o.sl)) < 1e-6);
      assert.ok(Math.abs(o.tp2 - o.entrada - INTRADIA.tp2Mult * (o.tp - o.entrada)) < 1e-6);
      assert.ok(o.tp1Bar === null || o.slBar === null); // nunca los dos
      if (o.slBar !== null) assert.ok(o.tp2Bar === null || o.tp2Bar < o.slBar);
    }
    // Una vela que toca TP1 y SL a la vez cuenta como TP1 (como el script).
    const op = r.ops.at(-1);
    const both = candles.slice(0, op.i + 1).concat([{ ...candles[op.i + 1], h: op.entrada * 1.2, l: op.entrada * 0.8, confirmed: true }]);
    const last = computeIntradia(both).ultima;
    assert.equal(last.tp1Bar, op.i + 1);
    assert.equal(last.slBar, null);
  });
});

describe('/api/mercado/intradia', () => {
  beforeEach(() => resetState());
  const ENV = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://socios.xztraders.com' };
  const NOW = candles.at(-1).t + 600_000;
  const okx = async (url) => {
    const u = new URL(url);
    assert.equal(u.searchParams.get('bar'), '1H');
    const after = Number(u.searchParams.get('after')) || Infinity;
    const list = candles.filter((c) => c.t < after).slice(-300).reverse();
    return Response.json({ code: '0', msg: '', data: list.map((c) => [String(c.t), String(c.o), String(c.h), String(c.l), String(c.c), String(c.v), '0', '0', c.confirmed ? '1' : '0']) });
  };
  const call = (token, query = '?moneda=BTC&tf=60') =>
    handleApi(new Request(`https://xztraders-socios.netlify.app/api/mercado/intradia${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), ENV, { now: NOW, fetchImpl: okx }).then((r) => r.json());
  const token = (deposit) => createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);

  it('pide sesión y el depósito mínimo', async () => {
    assert.deepEqual(await call(null), { ok: false, code: 'no_session' });
    assert.deepEqual(await call(token({ ok: false, amount: 0 })), { ok: false, code: 'no_deposit' });
    assert.equal((await call(token({ ok: true }), '?moneda=BTC&tf=1')).code, 'bad_request');
  });

  it('da velas, señales y la última operación, sin la lógica', async () => {
    const body = await call(token({ ok: true, amount: 500 }));
    assert.equal(body.ok, true);
    const s = body.intradia;
    assert.equal(s.velas.length, 500);
    assert.ok(s.senales.length > 0);
    assert.equal(s.senales.at(-1).t, TRADINGVIEW.at(-1)[0]);
    assert.equal(s.ultima.dir, 1);
    assert.equal(s.ultima.hasta - s.ultima.desde, INTRADIA.caja * 3600);
    assert.equal(s.stats.dias, 50);
  });
});

describe('función de Netlify', () => {
  it('declara todas las rutas de la API (si falta una, Netlify da 404)', () => {
    const fn = readFileSync(new URL('../netlify/functions/api.mjs', import.meta.url), 'utf8');
    const declared = new Set([...fn.match(/path: \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
    const routes = Object.keys(API_ROUTES);
    assert.ok(routes.includes('/api/mercado/intradia'));
    for (const r of routes) assert.ok(declared.has(r), `falta ${r} en netlify/functions/api.mjs`);
    // Y al revés: nada declarado en Netlify que la API no sepa responder.
    for (const r of declared) assert.ok(routes.includes(r), `${r} está en api.mjs pero no en API_ROUTES`);
  });
});
