import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { fetchTopTraders } from '../src/ballenas.js';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

// OKX: de más nuevo a más antiguo, [instante, largos/cortos].
const okx = (fail = false) => async (url) => {
  if (fail) return new Response('no', { status: 502 });
  const pos = url.includes('position-ratio');
  const data = Array.from({ length: 13 }, (_, i) => [String(1796650000000 - i * 300000), pos ? (i === 0 ? '1.5' : '1') : i === 0 ? '0.25' : '0.5']);
  return Response.json({ code: '0', msg: '', data });
};

describe('ballenas: top traders de OKX', () => {
  it('largos en % ahora y hace 1 hora', async () => {
    const r = await fetchTopTraders(okx());
    assert.deepEqual(r.posiciones, { t: 1796650000000, largos: 60, hace1h: 50 });
    assert.deepEqual(r.cuentas, { t: 1796650000000, largos: 20, hace1h: 33.3 });
  });
});

describe('/api/mercado/ballenas', () => {
  beforeEach(() => resetState());
  const ENV = { SESSION_SECRET: 'x'.repeat(40) };
  const NOW = Date.UTC(2026, 11, 7, 12);
  const call = (deposit, fetchImpl) => {
    const token = deposit && createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);
    return handleApi(new Request('https://xztraders-socios.netlify.app/api/mercado/ballenas', { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now: NOW, fetchImpl }).then((r) => r.json());
  };

  it('pide sesión y depósito', async () => {
    assert.deepEqual(await call(null, okx()), { ok: false, code: 'no_session' });
    assert.deepEqual(await call({ ok: false, amount: 0 }, okx()), { ok: false, code: 'no_deposit' });
  });

  it('da los top traders, o unavailable si OKX falla y no hay nada guardado', async () => {
    assert.deepEqual(await call({ ok: true }, okx(true)), { ok: false, code: 'unavailable' });
    const body = await call({ ok: true }, okx());
    assert.equal(body.ok, true);
    assert.equal(body.topTraders.posiciones.largos, 60);
  });
});
