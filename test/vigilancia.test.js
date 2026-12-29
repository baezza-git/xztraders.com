// Registros (src/log.js), salud (/api/salud), errores de la web (/api/error)
// y vigilancia de cada hora (src/vigilancia.js): si se cae la web, la API, la
// base de datos o el correo, avisa por email una vez, lo recuerda y avisa
// cuando se arregla.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { memoryStats, madridDay } from '../src/estadisticas.js';
import { clearLogs, flushLogs, limpiar, log, loggedMailer, pendingLogs } from '../src/log.js';
import { REMIND_MS, checkAll, diffAlerts, purgeLogs, runWatch } from '../src/vigilancia.js';

const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', RESEND_API_KEY: 're_test', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_KEY: 'service' };
// 26 dic 2026, 12:00 en Madrid (11:00 UTC).
const NOW = Date.UTC(2026, 11, 26, 11);
const UA = { 'User-Agent': 'Mozilla/5.0 (iPhone)' };

let lines;
beforeEach(() => {
  resetState();
  clearLogs();
  lines = [];
  for (const k of ['log', 'warn', 'error']) mock.method(console, k, (l) => lines.push(JSON.parse(l)));
});
afterEach(() => mock.restoreAll());

describe('registros (log.js)', () => {
  it('cada línea lleva hora, nivel y evento, y nunca emails, tokens ni contraseñas', () => {
    log('error', 'prueba', { error: 'fallo para ana.perez@gmail.com con token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcDEF123', password: 'secreta', cuenta: '0b9f4c1e-3f7a-4d2b-9a51-6f0e2d8c7b11', api_key: 'abc' });
    const l = lines[0];
    assert.equal(l.nivel, 'error');
    assert.equal(l.evento, 'prueba');
    assert.match(l.ts, /^\d{4}-\d\d-\d\dT/);
    assert.doesNotMatch(JSON.stringify(l), /ana\.perez|gmail|eyJhbGci|secreta/);
    assert.match(l.error, /\[email\].*\[oculto\]/);
    assert.equal(l.password, '[oculto]');
    assert.equal(l.api_key, '[oculto]');
    // Los ids de cuenta sí quedan.
    assert.equal(l.cuenta, '0b9f4c1e-3f7a-4d2b-9a51-6f0e2d8c7b11');
  });

  it('limpiar recorta textos largos y objetos anidados', () => {
    assert.equal(limpiar('hola '.repeat(200)).length, 301);
    assert.equal(limpiar({ a: { b: { c: { d: { e: 1 } } } } }).a.b.c.d, '[…]');
    assert.equal(limpiar(null), null);
  });

  it('guarda en Supabase los errores, avisos y emails; no cada visita', async () => {
    log('info', 'api', { ruta: '/api/me' });
    log('aviso', 'mercado_fallo', { fuente: 'mapa' });
    log('info', 'email_enviado', { asunto: 'Hola' });
    assert.deepEqual(pendingLogs().map((r) => r.evento), ['mercado_fallo', 'email_enviado']);
    const calls = [];
    const n = await flushLogs(ENV, async (url, init) => (calls.push({ url, init }), new Response(null, { status: 201 })));
    assert.equal(n, 2);
    assert.equal(calls[0].url, 'https://demo.supabase.co/rest/v1/registros');
    assert.equal(JSON.parse(calls[0].init.body).length, 2);
    assert.equal(pendingLogs().length, 0);
  });

  it('si Supabase falla, no rompe nada (queda el aviso en Netlify)', async () => {
    log('error', 'algo', {});
    const n = await flushLogs(ENV, async () => new Response('x', { status: 500 }));
    assert.equal(n, 0);
    assert.ok(lines.some((l) => l.evento === 'registros_sin_guardar'));
  });

  it('cada email queda registrado, sin el destinatario; los fallos se cuentan', async () => {
    const counts = {};
    const count = (k) => (counts[k] = (counts[k] || 0) + 1);
    await loggedMailer(async () => {}, { count, tipo: 'prueba' })({ to: 'ana@gmail.com', subject: 'Verifica tu email' });
    await assert.rejects(loggedMailer(async () => { throw new Error('Resend: HTTP 500'); }, { count })({ to: 'ana@gmail.com', subject: 'Otro' }));
    assert.deepEqual(lines.map((l) => [l.nivel, l.evento, l.asunto]), [['info', 'email_enviado', 'Verifica tu email'], ['error', 'email_fallo', 'Otro']]);
    assert.doesNotMatch(JSON.stringify(lines), /ana@gmail/);
    assert.equal(counts['emails:fallo'], 1);
  });
});

describe('API: una línea por petición', () => {
  it('ruta, método, estado y tiempo; 500 como error', async () => {
    await handleApi(new Request('https://x.test/api/me'), ENV, { now: NOW });
    const l = lines.find((x) => x.evento === 'api');
    assert.deepEqual([l.nivel, l.ruta, l.metodo, l.estado], ['info', '/api/me', 'GET', 200]);
    assert.equal(typeof l.ms, 'number');
  });

  it('un error inesperado queda como error y responde 500 sin detalles', async () => {
    const stats = { add: async () => {}, day: async () => { throw new TypeError('boom'); } };
    // /api/salud con unas estadísticas que lanzan: no es inesperado (lo captura).
    const r = await handleApi(new Request('https://x.test/api/salud'), ENV, { now: NOW, stats });
    assert.equal(r.status, 503);
    const body = await r.json();
    assert.equal(body.servicios.base_datos, 'fallo');
    assert.doesNotMatch(JSON.stringify(body), /boom/);
  });
});

describe('/api/salud', () => {
  it('todo bien: 200 sin secretos', async () => {
    const stats = memoryStats();
    const r = await handleApi(new Request('https://x.test/api/salud'), ENV, { now: NOW, stats });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.deepEqual(body.servicios, { api: 'ok', config: 'ok', base_datos: 'ok', correo: 'ok' });
    assert.doesNotMatch(JSON.stringify(body), /service|re_test|xxxx/);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
  });

  it('3 emails fallidos hoy: 503 (correo caído); 1 suelto, solo lo cuenta', async () => {
    const stats = memoryStats();
    await stats.add({ 'emails:fallo': 1 }, NOW);
    let body = await (await handleApi(new Request('https://x.test/api/salud'), ENV, { now: NOW, stats })).json();
    assert.equal(body.ok, true);
    assert.equal(body.servicios.correo, 'fallos_hoy');
    await stats.add({ 'emails:fallo': 2 }, NOW);
    resetState();
    const r = await handleApi(new Request('https://x.test/api/salud'), ENV, { now: NOW, stats });
    assert.equal(r.status, 503);
    body = await r.json();
    assert.equal(body.servicios.correo, 'fallos_hoy');
    assert.deepEqual(Object.keys(body).sort(), ['ok', 'servicios', 'ts']);
  });

  it('sin Resend o sin claves: 503', async () => {
    const r = await handleApi(new Request('https://x.test/api/salud'), { ...ENV, RESEND_API_KEY: '' }, { now: NOW, stats: memoryStats() });
    assert.equal(r.status, 503);
    assert.equal((await r.json()).servicios.correo, 'sin_config');
  });

  it('se guarda 1 minuto: no se puede usar para cargar Supabase', async () => {
    let n = 0;
    const stats = { add: async () => {}, day: async () => (n++, {}) };
    for (let i = 0; i < 5; i++) await handleApi(new Request('https://x.test/api/salud'), ENV, { now: NOW + i * 1000, stats });
    assert.equal(n, 1);
    await handleApi(new Request('https://x.test/api/salud'), ENV, { now: NOW + 61_000, stats });
    assert.equal(n, 2);
  });
});

describe('/api/error (errores de JavaScript de la web)', () => {
  const send = (body, headers = UA) => handleApi(new Request('https://x.test/api/error', { method: 'POST', headers: { 'Content-Type': 'text/plain', ...headers }, body: JSON.stringify(body) }), ENV, { now: NOW, stats });
  let stats;
  beforeEach(() => (stats = memoryStats()));

  it('queda en el registro y en el contador, sin parámetros ni emails', async () => {
    const r = await send({ p: '/socios/cashback/?x=ana@gmail.com', m: 'TypeError: x is undefined (ana@gmail.com)', s: 'https://xztraders.com/assets/js/main.min.js?v=1', l: 12, t: 'error' });
    assert.equal(r.status, 204);
    const l = lines.find((x) => x.evento === 'web_error');
    assert.equal(l.pagina, '/socios/cashback/');
    assert.equal(l.fuente, '/assets/js/main.min.js');
    assert.equal(l.linea, 12);
    assert.doesNotMatch(JSON.stringify(l), /ana@gmail/);
    assert.equal((await stats.day(madridDay(NOW)))['errores:web'], 1);
  });

  it('tipo: error, promesa o «capturado» (logWeb/logAdm); cualquier otro, error', async () => {
    for (const t of ['capturado', 'promesa', 'error', 'raro', undefined]) await send({ p: '/socios/', m: `fallo ${t}`, t });
    assert.deepEqual(lines.filter((x) => x.evento === 'web_error').map((x) => x.tipo), ['capturado', 'promesa', 'error', 'error', 'error']);
  });

  it('bots, páginas raras o sin mensaje: nada', async () => {
    await send({ p: '/', m: 'x' }, { 'User-Agent': 'Googlebot' });
    await send({ p: 'javascript:alert(1)', m: 'x' });
    await send({ p: '/', m: '' });
    await send('no es json');
    assert.equal((await stats.day(madridDay(NOW)))['errores:web'], undefined);
  });

  it('como mucho 100 cada 10 minutos (contra el abuso)', async () => {
    for (let i = 0; i < 105; i++) await send({ p: '/', m: `error ${i}` });
    assert.equal((await stats.day(madridDay(NOW)))['errores:web'], 100);
  });

  it('las peticiones bloqueadas no se guardan en la base de datos; los 500, sí', () => {
    log('aviso', 'api', { estado: 429 });
    log('aviso', 'limite_bloqueado', {});
    log('error', 'api', { estado: 500 });
    assert.deepEqual(pendingLogs().map((r) => [r.evento, r.nivel]), [['api', 'error']]);
  });

  it('desde otra web: prohibido', async () => {
    const r = await send({ p: '/', m: 'x' }, { ...UA, Origin: 'https://malo.example' });
    assert.equal(r.status, 403);
  });
});

describe('vigilancia', () => {
  const site = (over = {}) => async (url) => {
    const u = String(url);
    if (over[u] instanceof Error) throw over[u];
    if (over[u]) return over[u]();
    if (u === 'https://xztraders.com/') return new Response('<title>xztraders.com</title>', { status: 200 });
    if (u.endsWith('/api/salud')) return Response.json({ ok: true, servicios: { api: 'ok', config: 'ok', base_datos: 'ok', correo: 'ok' } });
    throw new Error(`inesperado ${u}`);
  };
  const store = () => {
    const m = new Map();
    return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v) };
  };

  it('todo bien: ningún problema ni email', async () => {
    const stats = memoryStats();
    await stats.add({ 'informe:enviado': 1 }, NOW);
    const sent = [];
    const r = await runWatch({ env: { ...ENV, REPORT_TO: 'yo@x.com' }, fetchImpl: site(), now: NOW, stats, mailer: async (m) => sent.push(m), store: store() });
    assert.deepEqual(r.problemas, {});
    assert.equal(sent.length, 0);
    assert.equal((await stats.day(madridDay(NOW)))['vigilancia:pasadas'], 1);
    assert.ok(lines.some((l) => l.evento === 'salud_ok'));
  });

  it('la API se cae: avisa una vez, lo recuerda a las 6 h y avisa al arreglarse', async () => {
    const stats = memoryStats();
    await stats.add({ 'informe:enviado': 1 }, NOW);
    const st = store();
    const sent = [];
    const env = { ...ENV, REPORT_TO: 'yo@x.com' };
    const down = site({ 'https://xztraders-socios.netlify.app/api/salud': new TypeError('fetch failed') });
    const mailer = async (m) => sent.push(m);
    await runWatch({ env, fetchImpl: down, now: NOW, stats, mailer, store: st });
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /⚠️.*API no responde/);
    assert.equal(sent[0].to, 'yo@x.com');
    // Una hora después, sigue caída: no repite.
    await runWatch({ env, fetchImpl: down, now: NOW + 3_600_000, stats, mailer, store: st });
    assert.equal(sent.length, 1);
    // A las 6 horas, lo recuerda.
    await runWatch({ env, fetchImpl: down, now: NOW + REMIND_MS, stats, mailer, store: st });
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /Sigue/);
    // Vuelve: avisa que se arregló.
    await runWatch({ env, fetchImpl: site(), now: NOW + REMIND_MS + 3_600_000, stats, mailer, store: st });
    assert.equal(sent.length, 3);
    assert.match(sent[2].subject, /✅/);
    assert.match(sent[2].text, /Arreglado: La API no responde/);
    assert.ok((await stats.day(madridDay(NOW)))['vigilancia:caidas'] >= 3);
  });

  it('si el correo también falla, queda en el registro y lo reintenta la próxima hora', async () => {
    const st = store();
    const env = { ...ENV, REPORT_TO: 'yo@x.com' };
    const down = site({ 'https://xztraders.com/': () => new Response('error', { status: 502 }) });
    let tries = 0;
    const mailer = async () => { tries++; throw new Error('Resend: HTTP 500'); };
    await runWatch({ env, fetchImpl: down, now: NOW, mailer, store: st });
    assert.ok(lines.some((l) => l.evento === 'salud_aviso_fallo'));
    await runWatch({ env, fetchImpl: down, now: NOW + 3_600_000, mailer, store: st });
    assert.equal(tries, 2);
  });

  it('detecta base de datos caída, correos fallando, tareas sin ejecutar y demasiados errores', async () => {
    const stats = memoryStats();
    // 20:00 en Madrid: ya tenía que haber pasado la tarea de correos y el informe.
    const late = Date.UTC(2026, 11, 26, 19);
    await stats.add({ 'emails:fallo': 2, 'errores:api': 25, 'errores:web': 40 }, late);
    const fetchImpl = site({ 'https://xztraders-socios.netlify.app/api/salud': () => Response.json({ ok: false, servicios: { api: 'ok', config: 'ok', base_datos: 'fallo', correo: 'ok' } }, { status: 503 }) });
    const { problemas } = await checkAll({ env: ENV, fetchImpl, now: late, stats });
    assert.deepEqual(Object.keys(problemas).sort(), ['api_errores', 'base_datos', 'correo_fallos', 'correos_tarea', 'informe', 'web_errores']);
  });

  it('por la mañana no pide aún la tarea de la tarde', async () => {
    const stats = memoryStats();
    await stats.add({ 'informe:enviado': 1 }, NOW);
    const { problemas } = await checkAll({ env: ENV, fetchImpl: site(), now: NOW, stats });
    assert.equal(problemas.correos_tarea, undefined);
  });

  it('una web que responde 200 pero no es la nuestra: caída', async () => {
    const { problemas } = await checkAll({ env: ENV, fetchImpl: site({ 'https://xztraders.com/': () => new Response('Parked domain', { status: 200 }) }), now: NOW });
    assert.ok(problemas.web);
  });

  it('diffAlerts: nuevos, siguen y arreglados', () => {
    const a = diffAlerts({ x: 'X' }, {}, 0);
    assert.deepEqual([a.nuevos, a.siguen, a.arreglados], [['x'], [], []]);
    const b = diffAlerts({ x: 'X' }, a.state, REMIND_MS - 1);
    assert.deepEqual([b.nuevos, b.siguen], [[], []]);
    const c = diffAlerts({}, a.state, 1);
    assert.deepEqual(c.arreglados, ['x']);
    assert.deepEqual(c.state, {});
  });

  it('borra los registros de más de 30 días', async () => {
    let call;
    const ok = await purgeLogs(ENV, { now: NOW, fetchImpl: async (url, init) => ((call = { url, init }), new Response(null, { status: 204 })) });
    assert.equal(ok, true);
    assert.equal(call.init.method, 'DELETE');
    assert.match(call.url, /\/rest\/v1\/registros\?ts=lt\.2026-11-26T11/);
  });
});
