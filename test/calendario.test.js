// Lista de respaldo del calendario económico (src/calendario.js y
// /api/mercado/calendario): por si el widget de Investing no carga (lo pidió
// el dueño el 29-12-2026). Noticias de EE. UU. de importancia alta de la
// semana (Forex Factory), traducidas, con caché, y si la fuente falla, la
// lista de antes o 503; siempre con su registro.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { CAL, fetchCalendar, getCalendar, parseCalendar, resetCalendar } from '../src/calendario.js';
import { TRANSLATE_URL } from '../src/noticias.js';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const ENV = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
// Como la respuesta real (29-12-2026): todas las monedas e importancias, hora de Nueva York.
const FEED = [
  { title: 'Bank Holiday', country: 'NZD', date: '2026-12-27T15:00:00-05:00', impact: 'Holiday', forecast: '', previous: '' },
  { title: 'Unemployment Claims', country: 'USD', date: '2026-12-31T08:30:00-05:00', impact: 'High', forecast: '225K', previous: '219K' },
  { title: 'CB Consumer Confidence', country: 'USD', date: '2026-12-29T10:00:00-05:00', impact: 'High', forecast: '93.0', previous: '92.9' },
  { title: 'Pending Home Sales m/m', country: 'USD', date: '2026-12-29T10:00:00-05:00', impact: 'Medium', forecast: '0.9%', previous: '1.5%' },
  { title: 'German Prelim CPI m/m', country: 'EUR', date: '2026-12-30T08:00:00-05:00', impact: 'High', forecast: '0.3%', previous: '-0.2%' },
  { title: '', country: 'USD', date: '2026-12-30T08:00:00-05:00', impact: 'High' },
  { title: 'Sin fecha', country: 'USD', date: 'mañana', impact: 'High' },
];

let lines;
beforeEach(() => {
  resetCalendar();
  resetState();
  lines = [];
  for (const k of ['log', 'warn', 'error']) mock.method(console, k, (l) => typeof l === 'string' && l.startsWith('{') && lines.push(JSON.parse(l)));
});
afterEach(() => mock.restoreAll());

// Fuente y traductor falsos (el traductor pone «ES: » delante).
function fake({ fail = false, translateFail = false, body = FEED } = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    if (url === TRANSLATE_URL) {
      calls.push('traductor');
      if (translateFail) return new Response('no', { status: 429 });
      const ls = new URLSearchParams(init.body).get('q').split('\n');
      return Response.json([ls.map((l, i) => [`ES: ${l}${i < ls.length - 1 ? '\n' : ''}`, l])]);
    }
    calls.push(url);
    if (fail === 'red') throw new TypeError('fetch failed');
    if (fail) return new Response('no', { status: 503 });
    return typeof body === 'string' ? new Response(body) : Response.json(body);
  };
  fn.calls = calls;
  return fn;
}

describe('calendario: leer la fuente', () => {
  it('solo EE. UU. e importancia alta, en orden de hora, con previsión y anterior', () => {
    const items = parseCalendar(FEED);
    assert.deepEqual(items.map((e) => e.titulo), ['CB Consumer Confidence', 'Unemployment Claims']);
    assert.deepEqual(items[0], { t: Date.parse('2026-12-29T15:00:00Z'), titulo: 'CB Consumer Confidence', prevision: '93.0', anterior: '92.9' });
    assert.deepEqual(parseCalendar([{ title: 'X', country: 'USD', date: '2026-12-29T10:00:00-05:00', impact: 'High', forecast: '', previous: '' }])[0].prevision, null);
  });
  it('respuesta rara: error claro; como mucho CAL.max eventos', () => {
    assert.throws(() => parseCalendar({}), /sin eventos/);
    assert.throws(() => parseCalendar(null), /sin eventos/);
    const many = Array.from({ length: 90 }, (_, i) => ({ title: `E${i}`, country: 'USD', impact: 'High', date: new Date(NOW + i * 60_000).toISOString() }));
    assert.equal(parseCalendar(many).length, CAL.max);
  });
  it('fetchCalendar: HTTP malo o cuerpo que no es JSON → error', async () => {
    await assert.rejects(fetchCalendar(fake({ fail: true })), /HTTP 503/);
    await assert.rejects(fetchCalendar(fake({ body: '<html>' })), /sin eventos/);
    assert.equal((await fetchCalendar(fake())).length, 2);
  });
});

describe('calendario: caché, traducción y fallos (getCalendar)', () => {
  it('traduce los títulos (con el original en «en») y guarda media hora para todos', async () => {
    const f = fake();
    const r = await getCalendar({ fetchImpl: f, now: NOW });
    assert.deepEqual(r.items.map((e) => [e.titulo, e.en]), [['ES: CB Consumer Confidence', 'CB Consumer Confidence'], ['ES: Unemployment Claims', 'Unemployment Claims']]);
    assert.equal(r.vieja, false);
    await getCalendar({ fetchImpl: f, now: NOW + CAL.cacheMs - 1 });
    assert.equal(f.calls.filter((c) => c === CAL.url).length, 1, 'media hora sin volver a preguntar');
    await getCalendar({ fetchImpl: f, now: NOW + CAL.cacheMs + 1 });
    assert.equal(f.calls.filter((c) => c === CAL.url).length, 2);
  });
  it('si el traductor falla, sale en inglés (y queda registrado)', async () => {
    const r = await getCalendar({ fetchImpl: fake({ translateFail: true }), now: NOW });
    assert.deepEqual(r.items.map((e) => e.titulo), ['CB Consumer Confidence', 'Unemployment Claims']);
    assert.ok(!r.items[0].en);
    assert.ok(lines.some((l) => l.evento === 'noticias_fuente_fallo'));
  });
  it('si la fuente falla: la lista de antes, marcada «vieja», reintento a los 2 min; registrado', async () => {
    await getCalendar({ fetchImpl: fake(), now: NOW });
    const down = fake({ fail: 'red' });
    const r = await getCalendar({ fetchImpl: down, now: NOW + CAL.cacheMs + 1 });
    assert.equal(r.vieja, true);
    assert.equal(r.actualizado, NOW);
    assert.equal(r.items.length, 2);
    const l = lines.find((x) => x.evento === 'calendario_fuente_fallo');
    assert.equal(l.nivel, 'aviso');
    assert.equal(l.con_lista_anterior, true);
    // Durante 2 min no vuelve a preguntar; después, sí (y si ya va bien, deja de ser vieja).
    await getCalendar({ fetchImpl: down, now: NOW + CAL.cacheMs + 60_000 });
    assert.equal(down.calls.length, 1);
    const ok = await getCalendar({ fetchImpl: fake(), now: NOW + CAL.cacheMs + CAL.retryMs + 2 });
    assert.equal(ok.vieja, false);
  });
  it('si la fuente falla y no hay lista de antes: error (registrado)', async () => {
    await assert.rejects(getCalendar({ fetchImpl: fake({ fail: true }), now: NOW }), /HTTP 503/);
    assert.equal(lines.find((x) => x.evento === 'calendario_fuente_fallo').con_lista_anterior, false);
  });
});

describe('/api/mercado/calendario', () => {
  const token = (deposit) => createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);
  const call = (tok, { method = 'GET', origin = 'https://xztraders.com', fetchImpl = fake() } = {}) =>
    handleApi(new Request('https://xztraders-socios.netlify.app/api/mercado/calendario', { method, headers: { Origin: origin, ...(tok ? { Authorization: `Bearer ${tok}` } : {}) } }), ENV, { now: NOW, fetchImpl });

  it('pide sesión y depósito, sin preguntar fuera', async () => {
    const f = fake();
    assert.deepEqual(await (await call(null, { fetchImpl: f })).json(), { ok: false, code: 'no_session' });
    assert.deepEqual(await (await call('falso', { fetchImpl: f })).json(), { ok: false, code: 'no_session' });
    assert.deepEqual(await (await call(token({ ok: false, amount: 0 }), { fetchImpl: f })).json(), { ok: false, code: 'no_deposit' });
    assert.equal(f.calls.length, 0);
  });
  it('con depósito: la lista', async () => {
    const r = await call(token({ ok: true, amount: 200 }));
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.equal(body.calendario.items.length, 2);
    assert.equal(body.calendario.vieja, false);
  });
  it('solo GET y solo desde nuestra web', async () => {
    assert.equal((await call(token({ ok: true }), { method: 'POST' })).status, 405);
    assert.equal((await call(token({ ok: true }), { origin: 'https://malo.example' })).status, 403);
  });
  it('fuente caída sin lista de antes: 503 sin detalles, y queda en el registro', async () => {
    const r = await call(token({ ok: true }), { fetchImpl: fake({ fail: true }) });
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { ok: false, code: 'unavailable' });
    assert.ok(lines.some((l) => l.evento === 'mercado_fallo' && l.fuente === 'calendario'));
  });
});
