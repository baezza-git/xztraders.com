import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState, SAMPLE_GAP_MS } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { sampleEmails } from '../src/correos.js';

// Correos de prueba (POST /api/admin/correos-prueba): lo pidió el dueño el
// 29-12-2026 («mándame un correo de prueba de cada uno»). Van a REPORT_TO,
// que solo está en Netlify, en una sola llamada a Resend.
const ENV = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', RESEND_API_KEY: 're_test', REPORT_TO: 'dueno@example.com', SITE_URL: 'https://xztraders.com' };
const NOW = Date.UTC(2026, 11, 29, 12);
const ADMIN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, NOW, 8);
const MEMBER = createSession({ uid: 'LBA1' }, ENV.SESSION_SECRET, NOW, 8);

function fakeResend(calls, status = 200) {
  return async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response('{"data":[]}', { status });
  };
}
const post = (body = {}, { token = ADMIN, env = ENV, fetchImpl, now = NOW } = {}) =>
  handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/correos-prueba', { method: 'POST', headers: { Origin: 'https://xztraders.com', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }), env, { now, fetchImpl, ip: '9.9.9.9' }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

describe('correos de prueba: qué se manda', () => {
  it('los 12 nuevos por defecto; los 24 con «todos»; asunto con [Prueba], fase, número y día', () => {
    const nuevos = sampleEmails(ENV);
    assert.equal(nuevos.length, 12);
    assert.equal(sampleEmails(ENV, { todos: true }).length, 24);
    assert.equal(nuevos[0].subject, '[Prueba] UID erróneo 4/6 · día 12 · Tu UID, arreglado en 1 minuto');
    assert.ok(nuevos.some((m) => m.subject.startsWith('[Prueba] No opera 3/6 · día 14 · El mercado se ha movido sin ti')));
    assert.ok(nuevos.every((m) => m.html.includes('/baja/#u=prueba&t=') && m.text));
  });
  it('BingX: el texto de BingX (sin cashback ni LBANK)', () => {
    const bx = sampleEmails(ENV, { exchange: 'bingx', todos: true });
    assert.ok(bx.every((m) => !/LBANK|cashback/i.test(m.text)));
    assert.ok(bx.some((m) => /BingX/.test(m.text)));
  });
});

describe('correos de prueba: POST /api/admin/correos-prueba', () => {
  beforeEach(() => resetState());

  it('manda los 12 y el de «Cashback aprobado» a REPORT_TO en una sola llamada a Resend', async () => {
    const calls = [];
    const r = await post({}, { fetchImpl: fakeResend(calls) });
    assert.deepEqual([r.status, r.ok, r.enviados], [200, true, 13]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.resend.com/emails/batch');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test');
    assert.equal(calls[0].body.length, 13);
    assert.match(calls[0].body.at(-1).subject, /^\[Prueba\] Cashback aprobado · Cashback aprobado: es hora de operar más barato/);
    assert.ok(calls[0].body.every((m) => m.to.length === 1 && m.to[0] === 'dueno@example.com' && m.subject.startsWith('[Prueba]') && m.html && m.from));
    assert.ok(!JSON.stringify(r).includes('dueno@'), 'el email del dueño no sale en la respuesta');
  });

  it('«todos» y BingX', async () => {
    const calls = [];
    const r = await post({ todos: true, exchange: 'bingx' }, { fetchImpl: fakeResend(calls) });
    assert.equal(r.enviados, 24, 'con BingX, sin el de cashback (es solo de LBANK)');
    assert.ok(calls[0].body.every((m) => !/LBANK/.test(m.text)));
  });

  it('solo la administración: sin sesión, con la de un socio o con GET, no', async () => {
    const calls = [];
    assert.equal((await post({}, { token: null, fetchImpl: fakeResend(calls) })).status, 401);
    assert.equal((await post({}, { token: MEMBER, fetchImpl: fakeResend(calls) })).status, 401);
    const get = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/correos-prueba', { headers: { Authorization: `Bearer ${ADMIN}` } }), ENV, { now: NOW });
    assert.equal(get.status, 405);
    assert.equal(calls.length, 0);
  });

  it('uno cada 2 minutos; si Resend falla, se puede repetir enseguida', async () => {
    const calls = [];
    assert.equal((await post({}, { fetchImpl: fakeResend(calls) })).status, 200);
    const again = await post({}, { fetchImpl: fakeResend(calls), now: NOW + 30_000 });
    assert.deepEqual([again.status, again.code], [429, 'muy_seguido']);
    assert.equal((await post({}, { fetchImpl: fakeResend(calls), now: NOW + SAMPLE_GAP_MS })).status, 200);
    assert.equal(calls.length, 2);
    resetState();
    const bad = await post({}, { fetchImpl: fakeResend([], 500) });
    assert.deepEqual([bad.status, bad.code], [502, 'unavailable']);
    const down = await post({}, { fetchImpl: () => Promise.reject(new Error('red')), now: NOW + 1000 });
    assert.equal(down.status, 502, 'tras un fallo no espera 2 minutos');
  });

  it('sin REPORT_TO o sin la clave de Resend: aviso, nada enviado', async () => {
    const calls = [];
    for (const env of [{ ...ENV, REPORT_TO: '' }, { ...ENV, RESEND_API_KEY: '' }]) {
      const r = await post({}, { env, fetchImpl: fakeResend(calls) });
      assert.deepEqual([r.status, r.code], [503, 'no_destino']);
    }
    assert.equal(calls.length, 0);
  });
});
