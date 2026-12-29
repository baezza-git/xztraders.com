// Funciones de Netlify (netlify/functions/*.mjs) y almacenes (src/blobs.js):
// que cada tarea programada se lanza con su clave, que sin clave no hace nada,
// que los fallos quedan en el registro y que la API responde por la función.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { blobStore } from '../src/blobs.js';
import { mailJobKey, runMailJob } from '../src/correos.js';
import { memoryAccounts } from '../src/cuentas.js';
import { clearLogs } from '../src/log.js';
import { resetState } from '../src/handler.js';
import api, { config as apiConfig } from '../netlify/functions/api.mjs';
import correosCron, { config as correosCronConfig } from '../netlify/functions/correos-cron.mjs';
import correosJob, { config as correosJobConfig } from '../netlify/functions/correos-job.mjs';
import vigilanciaCron, { config as vigilanciaConfig } from '../netlify/functions/vigilancia-cron.mjs';
import frescuraCron from '../netlify/functions/frescura-cron.mjs';
import frescuraJob from '../netlify/functions/frescura-job.mjs';
import { FRESCURA_HASTA, frescuraKey } from '../src/frescura.js';

const SESSION_SECRET = 's'.repeat(40);
const realFetch = globalThis.fetch;
const realEnv = process.env;
let lines;
let calls;

beforeEach(() => {
  resetState();
  clearLogs();
  lines = [];
  calls = [];
  for (const k of ['log', 'warn', 'error']) mock.method(console, k, (l) => lines.push(typeof l === 'string' && l.startsWith('{') ? JSON.parse(l) : { texto: String(l) }));
});
afterEach(() => {
  mock.restoreAll();
  globalThis.fetch = realFetch;
  process.env = realEnv;
});
const events = () => lines.map((l) => l.evento);
const fakeFetch = (routes) => {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    for (const [re, fn] of routes) if (re.test(u)) return fn(u, init);
    throw new Error(`fetch inesperado: ${u}`);
  };
};

describe('blobs.js: un fallo de Netlify Blobs no tumba la API', () => {
  it('si el almacén no se puede abrir: null y queda en el registro', () => {
    const store = blobStore('x', {}, () => {
      throw new Error('sin contexto de Netlify');
    });
    assert.equal(store, null);
    assert.ok(events().includes('blobs_no_disponible'));
  });

  it('lee y guarda JSON con el almacén de Netlify', async () => {
    const m = new Map();
    const store = blobStore('x', {}, () => ({ get: async (k, o) => (assert.deepEqual(o, { type: 'json' }), m.get(k) ?? null), setJSON: async (k, v) => void m.set(k, v) }));
    await store.set('a', { n: 1 });
    assert.deepEqual(await store.get('a'), { n: 1 });
    assert.equal(await store.get('nada'), null);
  });

  it('si leer o guardar falla: lo registra y lanza el error (quien llama decide)', async () => {
    const store = blobStore('y', {}, () => ({ get: async () => { throw new Error('lectura'); }, setJSON: async () => { throw new Error('escritura'); } }));
    await assert.rejects(store.get('a'), /lectura/);
    await assert.rejects(store.set('a', 1), /escritura/);
    assert.deepEqual(events().filter((e) => e?.startsWith('blobs_')), ['blobs_lectura_fallo', 'blobs_escritura_fallo']);
  });
});

describe('api.mjs: la API por la función de Netlify', () => {
  it('responde /api/salud y declara el límite por IP del CDN', async () => {
    process.env = { ...realEnv, SESSION_SECRET, LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', RESEND_API_KEY: 're', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'svc' };
    fakeFetch([[/db\.test\/rest\/v1\/estadisticas/, () => Response.json([])], [/db\.test\/rest\/v1\/rpc/, () => new Response(null, { status: 204 })], [/db\.test\/rest\/v1\/registros/, () => new Response(null, { status: 201 })]]);
    const r = await api(new Request('https://xztraders-socios.netlify.app/api/salud'), { ip: '203.0.113.1' });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, true);
    assert.deepEqual(apiConfig.rateLimit, { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 120 });
  });

  it('los errores y avisos se guardan en la tabla registros al acabar la petición', async () => {
    process.env = { ...realEnv, SESSION_SECRET, LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'svc' };
    fakeFetch([[/db\.test\/rest\/v1\/estadisticas/, () => new Response('caído', { status: 500 })], [/db\.test\/rest\/v1\/rpc/, () => new Response(null, { status: 204 })], [/db\.test\/rest\/v1\/registros/, () => new Response(null, { status: 201 })]]);
    const r = await api(new Request('https://xztraders-socios.netlify.app/api/salud'), { ip: '203.0.113.1' });
    assert.equal(r.status, 503);
    const saved = calls.filter((c) => c.url.endsWith('/rest/v1/registros'));
    assert.equal(saved.length, 1);
    const rows = JSON.parse(saved[0].init.body);
    assert.ok(rows.some((x) => x.evento === 'salud_mal'));
    assert.ok(rows.every((x) => x.ts && x.nivel && x.evento));
  });
});

describe('correos: cron y función de fondo', () => {
  it('el cron lanza la función de fondo con la clave, a las 16:07 y 17:07 UTC', async () => {
    process.env = { ...realEnv, SESSION_SECRET };
    fakeFetch([[/\/api\/correos-job$/, () => new Response(null, { status: 202 })]]);
    await correosCron(null, { site: { url: 'https://api.test' } });
    assert.equal(calls[0].url, 'https://api.test/api/correos-job');
    assert.equal(calls[0].init.headers['x-correos-key'], mailJobKey({ SESSION_SECRET }));
    assert.equal(correosCronConfig.schedule, '7 16,17 * * *');
    assert.deepEqual(correosJobConfig, { background: true, path: '/api/correos-job' });
    assert.equal(lines.find((l) => l.evento === 'correos_cron').nivel, 'info');
  });

  it('si la función de fondo no arranca, queda como error', async () => {
    process.env = { ...realEnv, SESSION_SECRET };
    fakeFetch([[/\/api\/correos-job$/, () => new Response('x', { status: 500 })]]);
    await correosCron(null, { site: { url: 'https://api.test' } });
    assert.equal(lines.find((l) => l.evento === 'correos_cron').nivel, 'error');
  });

  it('sin la clave buena, o sin POST, no hace nada', async () => {
    process.env = { ...realEnv, SESSION_SECRET, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'x', RESEND_API_KEY: 'x' };
    fakeFetch([]);
    await correosJob(new Request('https://api.test/api/correos-job', { method: 'POST' }));
    await correosJob(new Request('https://api.test/api/correos-job', { method: 'POST', headers: { 'x-correos-key': 'mala' } }));
    await correosJob(new Request('https://api.test/api/correos-job', { headers: { 'x-correos-key': mailJobKey({ SESSION_SECRET }) } }));
    assert.equal(calls.length, 0);
    assert.equal(events().filter((e) => e === 'correos_sin_clave').length, 3);
  });

  it('sin Supabase o Resend configurados, queda como error y no hace nada', async () => {
    process.env = { ...realEnv, SESSION_SECRET };
    fakeFetch([]);
    await correosJob(new Request('https://api.test/api/correos-job', { method: 'POST', headers: { 'x-correos-key': mailJobKey({ SESSION_SECRET }) } }));
    assert.equal(calls.length, 0);
    assert.equal(lines.find((l) => l.evento === 'correos_sin_config').nivel, 'error');
  });

  it('corta tras 5 fallos SEGUIDOS del exchange (un acierto en medio reinicia la cuenta)', async () => {
    const accounts = memoryAccounts();
    const uids = ['F1', 'F2', 'OK', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8'];
    for (const uid of uids) {
      const a = await accounts.insert({ email: `${uid}@x.com`, exchange: 'lbank', uid });
      await accounts.update(a.id, { verified: true });
    }
    const seen = [];
    const check = async (acc) => (seen.push(acc.uid), acc.uid === 'OK' ? { result: { ok: true, stats: { pending: 'not_registered' } } } : { error: new Response('', { status: 502 }) });
    const out = await runMailJob({ env: { SESSION_SECRET }, accounts, mailer: async () => {}, check, now: () => Date.UTC(2026, 11, 1, 16), pauseMs: 0, sleep: async () => {} });
    // F1, F2 fallan; OK reinicia; F3…F7 son 5 seguidos → corta antes de F8.
    assert.equal(seen.length, 8);
    assert.equal(out.errors, 7);
    assert.equal(out.checked, 1);
    assert.ok(events().includes('correos_cortado'));
  });
});

describe('vigilancia-cron.mjs', () => {
  const env = { SESSION_SECRET, LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', RESEND_API_KEY: 're', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'svc', REPORT_TO: 'dueno@example.com', URL: 'https://api.test', SITE_URL: 'https://web.test' };

  it('cada hora en el minuto 23', () => {
    assert.equal(vigilanciaConfig.schedule, '23 * * * *');
  });

  it('todo bien: suma la pasada, no manda emails y guarda los registros', async () => {
    process.env = { ...realEnv, ...env };
    fakeFetch([
      [/^https:\/\/web\.test\/$/, () => new Response('<title>xztraders</title>')],
      [/api\.test\/api\/salud$/, () => Response.json({ ok: true, servicios: { api: 'ok', config: 'ok', base_datos: 'ok', correo: 'ok' } })],
      [/db\.test\/rest\/v1\/estadisticas/, () => Response.json([{ clave: 'informe:enviado', valor: 1 }, { clave: 'correos:pasadas', valor: 1 }])],
      [/db\.test\/rest\/v1\/rpc\/sumar_estadisticas/, () => new Response(null, { status: 204 })],
      [/db\.test\/rest\/v1\/registros/, () => new Response(null, { status: 201 })],
    ]);
    await vigilanciaCron();
    assert.equal(calls.filter((c) => c.url.includes('resend')).length, 0);
    const sum = calls.find((c) => c.url.includes('sumar_estadisticas'));
    assert.equal(JSON.parse(sum.init.body).p_valores['vigilancia:pasadas'], 1);
    assert.ok(events().includes('salud_ok'));
  });

  it('la API caída: email de aviso al dueño (por Resend) y queda en el registro', async () => {
    process.env = { ...realEnv, ...env };
    fakeFetch([
      [/^https:\/\/web\.test\/$/, () => new Response('<title>xztraders</title>')],
      [/api\.test\/api\/salud$/, () => new Response('Bad gateway', { status: 502 })],
      [/db\.test\/rest\/v1\/estadisticas/, () => Response.json([{ clave: 'informe:enviado', valor: 1 }, { clave: 'correos:pasadas', valor: 1 }])],
      [/db\.test\/rest\/v1\/rpc\/sumar_estadisticas/, () => new Response(null, { status: 204 })],
      [/db\.test\/rest\/v1\/registros/, () => new Response(null, { status: 201 })],
      [/api\.resend\.com\/emails/, () => Response.json({ id: '1' })],
    ]);
    await vigilanciaCron();
    const mail = calls.find((c) => c.url.includes('resend'));
    assert.ok(mail, 'tenía que mandar el aviso');
    const body = JSON.parse(mail.init.body);
    assert.deepEqual(body.to, ['dueno@example.com']);
    assert.match(body.subject, /⚠️.*API no responde/);
    assert.ok(events().includes('salud_alerta'));
    assert.ok(events().includes('email_enviado'));
    const saved = JSON.parse(calls.find((c) => c.url.endsWith('/rest/v1/registros')).init.body);
    assert.ok(saved.some((r) => r.evento === 'salud_alerta'));
    // Nunca el email del dueño en los registros.
    assert.doesNotMatch(JSON.stringify(lines), /dueno@example\.com/);
  });

  it('si algo revienta dentro, queda como vigilancia_fallo y no lanza', async () => {
    process.env = { ...realEnv, ...env };
    fakeFetch([[/.*/, () => { throw new Error('red caída'); }]]);
    await vigilanciaCron();
    assert.ok(events().includes('salud_alerta') || events().includes('vigilancia_fallo'));
  });
});

describe('frescura-cron.mjs (medición temporal)', () => {
  it('después de FRESCURA_HASTA no hace nada', async () => {
    fakeFetch([]);
    mock.method(Date, 'now', () => FRESCURA_HASTA + 1);
    await frescuraCron(null, { site: { url: 'https://api.test' } });
    assert.equal(calls.length, 0);
  });
});

describe('frescura-job.mjs (medición temporal)', () => {
  const env = { SESSION_SECRET };
  const req = (key, method = 'POST') => new Request('https://api.test/api/frescura-job', { method, headers: key ? { 'x-frescura-key': key } : {} });
  it('sin la clave, con otra clave o sin POST no hace nada', async () => {
    process.env = { ...realEnv, ...env };
    fakeFetch([]);
    await frescuraJob(req(null));
    await frescuraJob(req('mala'));
    await frescuraJob(req(frescuraKey(env), 'GET'));
    assert.equal(calls.length, 0);
    assert.deepEqual(events(), []);
  });
  it('con la clave, después de FRESCURA_HASTA no mide ni guarda nada', async () => {
    process.env = { ...realEnv, ...env };
    fakeFetch([]);
    mock.method(Date, 'now', () => FRESCURA_HASTA + 1);
    await frescuraJob(req(frescuraKey(env)));
    assert.equal(calls.length, 0);
    assert.ok(!events().includes('frescura_fallo'));
  });
});
