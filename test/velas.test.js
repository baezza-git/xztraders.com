// Velas de los gráficos (Volume Profile, Fibonacci, EMA 200) desde nuestro
// servidor: GET /api/mercado/velas (src/velas.js). Sesión y depósito, monedas
// y temporalidades permitidas, el volumen en USDT, la caché, y qué pasa si
// OKX falla (con caché, lo guardado; sin caché, 503 y la web va a OKX).
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { API_ROUTES, handleApi, resetState } from '../src/handler.js';
import { VELAS_MAX_PAGES, VELAS_TFS, okxBars } from '../src/velas.js';
import { COINS } from '../src/monedas.js';
import { createSession } from '../src/session.js';
import { flushLogs } from '../src/log.js';

const ENV = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const NOW = Date.UTC(2026, 11, 26, 12);
const MIN15 = 900;

// OKX falso: velas de 15 min hacia atrás desde NOW; `history-candles` de 100 en 100.
function fakeOkx({ total = 700, fail = null, calls = [] } = {}) {
  return async (url) => {
    calls.push(url);
    const u = new URL(url);
    if (fail?.(u)) return Response.json({ code: '50011', msg: 'Too Many Requests', data: [] });
    const after = Number(u.searchParams.get('after')) || Infinity;
    const limit = Number(u.searchParams.get('limit'));
    const coin = u.searchParams.get('instId').split('-')[0];
    const base = coin === 'ETH' ? 1500 : 49000;
    const rows = [];
    for (let i = 0; i < total; i++) {
      const t = (Math.floor(NOW / 1000 / MIN15) - i) * MIN15 * 1000;
      if (t >= after) continue;
      rows.push([String(t), String(base + i), String(base + i + 5), String(base + i - 5), String(base + i + 1), '10', '0.1', String(1000 + i), '1']);
      if (rows.length >= limit) break;
    }
    return Response.json({ code: '0', msg: '', data: rows });
  };
}
const token = (deposit = { ok: true, amount: 500 }) => createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);
const call = (query, { tk = token(), now = NOW, fetchImpl = fakeOkx(), method = 'GET' } = {}) =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/mercado/velas${query}`, { method, headers: tk ? { Authorization: `Bearer ${tk}`, Origin: 'https://xztraders.com' } : { Origin: 'https://xztraders.com' } }), ENV, { now, fetchImpl }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

beforeEach(() => resetState());

describe('/api/mercado/velas: quién puede y qué se puede pedir', () => {
  it('sin sesión o sin depósito, nada (y sin llamar a OKX)', async () => {
    const calls = [];
    assert.deepEqual(await call('?moneda=ETH&tf=15m', { tk: null, fetchImpl: fakeOkx({ calls }) }), { status: 200, ok: false, code: 'no_session' });
    assert.deepEqual(await call('?moneda=ETH&tf=15m', { tk: token({ ok: false, amount: 0 }), fetchImpl: fakeOkx({ calls }) }), { status: 200, ok: false, code: 'no_deposit' });
    assert.deepEqual(await call('?moneda=ETH&tf=15m', { tk: 'roto.token', fetchImpl: fakeOkx({ calls }) }), { status: 200, ok: false, code: 'no_session' });
    assert.equal(calls.length, 0);
  });

  it('moneda, temporalidad y páginas fuera de lo permitido: 400', async () => {
    for (const q of ['?moneda=FOO&tf=15m', '?moneda=ETH&tf=2m', '?moneda=ETH&tf=__proto__', '?moneda=ETH&tf=toString', '?moneda=ETH&tf=15m&paginas=10', '?moneda=ETH&tf=15m&paginas=-1', '?moneda=ETH&tf=15m&paginas=1.5', '?moneda=ETH&tf=15m&paginas=abc', '?moneda=ETH%26instId%3DX&tf=15m']) {
      assert.equal((await call(q)).code, 'bad_request', q);
    }
  });

  it('todas las monedas de la web y todas las temporalidades valen', async () => {
    for (const coin of COINS) assert.equal((await call(`?moneda=${coin}&tf=15m&paginas=0`)).ok, true, coin);
    for (const tf of Object.keys(VELAS_TFS)) assert.equal((await call(`?moneda=BTC&tf=${encodeURIComponent(tf)}&paginas=0`)).ok, true, tf);
    assert.equal((await call(`?moneda=eth&tf=15m&paginas=${VELAS_MAX_PAGES}`)).moneda, 'ETH'); // en minúsculas también
  });

  it('solo GET; la ruta está en la función de Netlify', async () => {
    assert.equal((await call('?moneda=ETH&tf=15m', { method: 'POST' })).status, 405);
    assert.deepEqual(API_ROUTES['/api/mercado/velas'], ['GET']);
  });
});

describe('/api/mercado/velas: las velas', () => {
  it('ETH (no solo BTC): 300 recientes + páginas de 100, en orden y con el volumen en USDT', async () => {
    const calls = [];
    const r = await call('?moneda=ETH&tf=15m&paginas=3', { fetchImpl: fakeOkx({ calls }) });
    assert.equal(r.ok, true);
    assert.equal(r.moneda, 'ETH');
    assert.equal(r.tf, '15m');
    assert.equal(r.velas.length, 600);
    assert.equal(calls.length, 4);
    assert.match(calls[0], /candles\?instId=ETH-USDT-SWAP&bar=15m&limit=300$/);
    assert.match(calls[1], /history-candles\?instId=ETH-USDT-SWAP&bar=15m&limit=100&after=\d+$/);
    for (let i = 1; i < r.velas.length; i++) assert.ok(r.velas[i][0] > r.velas[i - 1][0], 'de más antigua a más nueva');
    const last = r.velas.at(-1);
    assert.deepEqual(last, [Math.floor(NOW / 1000 / MIN15) * MIN15, 1500, 1505, 1495, 1501, 1000]); // [t, o, h, l, c, volumen USDT]
  });

  it('1D usa la vela diaria de UTC de OKX', async () => {
    const calls = [];
    await call('?moneda=BTC&tf=1D&paginas=0', { fetchImpl: fakeOkx({ calls }) });
    assert.match(calls[0], /bar=1Dutc/);
  });

  it('si OKX ya no tiene más historia, para (sin pedir de más)', async () => {
    const calls = [];
    const r = await call('?moneda=BTC&tf=15m&paginas=9', { fetchImpl: fakeOkx({ total: 350, calls }) });
    assert.equal(r.velas.length, 350);
    assert.equal(calls.length, 3); // 300 + 50 + una vacía
  });

  it('si falla una página antigua, da las que tiene', async () => {
    const r = await call('?moneda=BTC&tf=15m&paginas=3', { fetchImpl: fakeOkx({ fail: (u) => u.pathname.endsWith('history-candles') }) });
    assert.equal(r.ok, true);
    assert.equal(r.velas.length, 300);
  });

  it('quita velas rotas (sin números o con volumen negativo) y repetidas', async () => {
    const list = await okxBars('BTC', '15m', 0, async () =>
      Response.json({ code: '0', data: [['2000', '1', '2', '0.5', '1.5', '0', '0', '10'], ['2000', '1', '2', '0.5', '1.6', '0', '0', '11'], ['1000', 'x', '2', '0.5', '1.5', '0', '0', '10'], ['900', '1', '2', '0.5', '1.5', '0', '0', '-3']] })
    );
    assert.deepEqual(list, [[2, 1, 2, 0.5, 1.6, 11]]);
  });
});

describe('/api/mercado/velas: caché y fallos de OKX', () => {
  it('las mismas velas para todos unos segundos (sin volver a OKX)', async () => {
    const calls = [];
    const fetchImpl = fakeOkx({ calls });
    await call('?moneda=ETH&tf=15m&paginas=0', { fetchImpl });
    await call('?moneda=ETH&tf=15m&paginas=0', { fetchImpl, now: NOW + 20_000 });
    assert.equal(calls.length, 1);
    await call('?moneda=ETH&tf=15m&paginas=0', { fetchImpl, now: NOW + VELAS_TFS['15m'].ttl + 1 });
    assert.equal(calls.length, 2);
    // Otra moneda u otra temporalidad, aparte.
    await call('?moneda=SOL&tf=15m&paginas=0', { fetchImpl });
    await call('?moneda=ETH&tf=1H&paginas=0', { fetchImpl });
    assert.equal(calls.length, 4);
  });

  it('OKX falla con caché: da lo guardado; sin caché: 503 (y queda en el registro con la moneda)', async () => {
    await call('?moneda=ETH&tf=15m&paginas=0');
    const down = fakeOkx({ fail: () => true });
    const later = await call('?moneda=ETH&tf=15m&paginas=0', { fetchImpl: down, now: NOW + 60_000 });
    assert.equal(later.ok, true);
    assert.equal(later.velas.length, 300);
    const posts = [];
    const r = await call('?moneda=SOL&tf=15m&paginas=0', { fetchImpl: down });
    assert.deepEqual(r, { status: 503, ok: false, code: 'unavailable' });
    await flushLogs({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k' }, async (url, opts) => posts.push(JSON.parse(opts.body)));
    const rows = posts.flat().filter((x) => x.evento === 'mercado_fallo');
    assert.ok(rows.some((x) => x.datos?.moneda === 'SOL' && x.datos?.fuente === 'velas'), JSON.stringify(rows));
  });

  it('OKX responde vacío: 503, no se guarda una lista vacía', async () => {
    const empty = async () => Response.json({ code: '0', data: [] });
    assert.equal((await call('?moneda=ETH&tf=15m&paginas=0', { fetchImpl: empty })).status, 503);
    assert.equal((await call('?moneda=ETH&tf=15m&paginas=0')).velas.length, 300);
  });

  it('OKX no responde JSON: 503', async () => {
    assert.equal((await call('?moneda=ETH&tf=15m&paginas=0', { fetchImpl: async () => new Response('<html>', { status: 502 }) })).status, 503);
  });
});
