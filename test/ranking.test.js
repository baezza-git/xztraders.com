// Ranking semanal de volumen de futuros en LBANK (src/ranking.js, GET
// /api/ranking y netlify/functions/ranking-*.mjs): la semana de LBANK, el
// nombre público (alias o UID con asteriscos: nunca el UID entero), quién
// entra, el cálculo con LBANK (despacio, reintento, fallos, sin tiempo,
// LBANK caído) y lo que ve cada socio (su puesto y lo que le falta).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { API_ROUTES, handleApi, resetState } from '../src/handler.js';
import { RANKING, buildRanking, maskUid, publicName, rankingAccounts, rankingJobKey, rankingView, weekStart } from '../src/ranking.js';
import { memoryAccounts } from '../src/cuentas.js';
import { createSession } from '../src/session.js';
import { clearLogs, pendingLogs } from '../src/log.js';

const ENV = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Lunes 21-12-2026 a las 00:00 de China = domingo 20-12 a las 16:00 UTC.
const LUNES = Date.UTC(2026, 11, 20, 16);
const NOW = LUNES + 3 * DAY + 5 * HOUR; // jueves
const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
};
const lbank = (volumes, { calls = [], fail = () => false } = {}) => async (url) => {
  const u = new URL(url);
  const p = Object.fromEntries(u.searchParams);
  const uid = p.openId || p.numOpenId;
  calls.push({ path: u.pathname, ...p });
  if (fail(uid, calls)) return Response.json({ result: 'false', error_code: 10009, msg: 'caído' });
  return Response.json({ result: 'true', error_code: 0, data: { turnover: String(volumes[uid] ?? 0), fee: '1' }, ts: 1 });
};
const noSleep = async () => {};
const acc = (id, uid, extra = {}) => ({ id, exchange: 'lbank', uid, alias: null, verified: true, master: false, ...extra });
const ACCOUNTS = [acc('a1', '12345678', { alias: 'Carlos' }), acc('a2', 'LBA7XK9Q2'), acc('a3', '99887766'), acc('a4', '55554444')];
const fakeAccounts = (list = ACCOUNTS) => ({ forRanking: async () => structuredClone(list) });
const req = (token, { method = 'GET', origin = 'https://xztraders.com' } = {}) =>
  new Request('https://xztraders-socios.netlify.app/api/ranking', { method, headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
const token = (data) => createSession(data, ENV.SESSION_SECRET, NOW, 24);

beforeEach(() => {
  resetState();
  clearLogs();
});

describe('la semana de LBANK', () => {
  it('empieza el lunes a las 00:00 de China (domingo 17:00 en España en invierno)', () => {
    assert.equal(weekStart(NOW), LUNES);
    assert.equal(weekStart(LUNES), LUNES);
    assert.equal(weekStart(LUNES - 1), LUNES - 7 * DAY, 'un ms antes: semana anterior');
    assert.equal(weekStart(LUNES + 7 * DAY - 1), LUNES, 'domingo 23:59:59 de China: aún esta semana');
    assert.equal(new Date(LUNES + 8 * HOUR).getUTCDay(), 1);
  });
});

describe('nombre público: alias o UID con asteriscos', () => {
  it('nunca el UID entero', () => {
    assert.equal(maskUid('12345678'), '12****78');
    assert.equal(maskUid('LBA7XK9Q2'), 'LB****Q2');
    assert.equal(maskUid('123456'), '1****6');
    assert.equal(maskUid('1234'), '****');
    assert.equal(maskUid(''), '****');
    assert.equal(maskUid(null), '****');
    for (const uid of ['12345678', '987654321012', 'LBA7XK9Q2']) assert.ok(!maskUid(uid).includes(uid.slice(2, -2)), uid);
  });
  it('el alias válido; si no lo es o no hay, el UID con asteriscos', () => {
    assert.equal(publicName({ uid: '12345678', alias: 'Carlos' }), 'Carlos');
    assert.equal(publicName({ uid: '12345678', alias: '  Ana  Pi ' }), 'Ana Pi');
    assert.equal(publicName({ uid: '12345678', alias: null }), '12****78');
    assert.equal(publicName({ uid: '12345678', alias: '<script>' }), '12****78');
    assert.equal(publicName({ uid: '12345678', alias: 'x' }), '12****78');
    assert.equal(publicName({ uid: '12345678', alias: 42 }), '12****78');
  });
});

describe('quién entra', () => {
  it('solo LBANK, confirmados, sin master, con UID válido; una vez por UID (mejor con alias)', () => {
    const list = rankingAccounts([
      acc('a1', '12345678'),
      acc('a2', '12345678', { alias: 'Carlos' }),
      acc('b', '11112222', { exchange: 'bingx' }),
      acc('c', '33334444', { verified: false }),
      acc('d', '55556666', { master: true }),
      acc('e', 'no-vale'),
      acc('f', ' lba7xk9q2 '),
      null,
    ]);
    assert.deepEqual(list.map((a) => [a.id, a.uid]), [['a2', '12345678'], ['f', 'LBA7XK9Q2']]);
    assert.deepEqual(rankingAccounts(null), []);
  });
  it('la base de datos de pruebas da lo mismo, sin emails ni contraseñas', async () => {
    const db = memoryAccounts();
    await db.insert({ email: 'a@example.com', exchange: 'lbank', uid: '12345678', verified: true, alias: 'Carlos', pass_hash: 'h' });
    await db.insert({ email: 'b@example.com', exchange: 'bingx', uid: '1234567', verified: true });
    await db.insert({ email: 'c@example.com', exchange: 'lbank', uid: '99999999', verified: false });
    await db.insert({ email: 'd@example.com', exchange: 'lbank', uid: '88888888', verified: true, master: true });
    const rows = await db.forRanking();
    assert.deepEqual(rows.map((r) => r.uid), ['12345678']);
    assert.deepEqual(Object.keys(rows[0]).sort(), ['alias', 'exchange', 'id', 'master', 'uid', 'verified']);
  });
  it('en Supabase pide solo lo necesario (sin email) y con los filtros', () => {
    const src = readFileSync(new URL('../src/cuentas.js', import.meta.url), 'utf8');
    const line = src.split('\n').find((l) => l.includes('forRanking: () =>'));
    assert.match(line, /select=id,exchange,uid,alias,verified,master&exchange=eq\.lbank&verified=is\.true&master=is\.false/);
    assert.doesNotMatch(line, /email|pass/);
  });
});

describe('cálculo con LBANK (buildRanking)', () => {
  const VOLS = { 12345678: 15200.5, LBA7XK9Q2: 98000, 99887766: 0, 55554444: 15200.5 };

  it('pregunta tradeTotalNew SELF desde el lunes, ordena y guarda sin los de volumen 0', async () => {
    const calls = [];
    const sleeps = [];
    const store = memStore();
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store, fetchImpl: lbank(VOLS, { calls }), now: NOW, sleep: async (ms) => sleeps.push(ms) });
    assert.equal(calls.length, 4);
    for (const c of calls) {
      assert.equal(c.path, '/affiliate-api/v2/future/tradeTotalNew');
      assert.equal(c.userType, 'SELF');
      assert.equal(Number(c.startTime), LUNES);
      assert.equal(Number(c.endTime), NOW);
    }
    assert.equal(calls[1].openId, 'LBA7XK9Q2');
    assert.equal(calls[0].numOpenId, '12345678');
    assert.ok(sleeps.every((ms) => ms === RANKING.paceMs) && sleeps.length === 4, 'despacio: una consulta cada 2,5 s');
    assert.deepEqual(out.filas.map((f) => [f.nombre, f.volumen]), [['LB****Q2', 98000], ['55****44', 15200.5], ['Carlos', 15200.5]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
    assert.equal(out.semana, LUNES);
    assert.equal(out.fin, LUNES + 7 * DAY);
    assert.equal(out.socios, 4);
    assert.deepEqual(store.m.get(RANKING.key), out);
    assert.ok(!pendingLogs().some((l) => l.evento === 'ranking_incompleto'), 'todo bien: sin aviso');
  });
  it('un fallo: reintenta una vez a los 10 s; si sigue, usa su cifra anterior de esta semana', async () => {
    const store = memStore({ [RANKING.key]: { semana: LUNES, filas: [{ id: 'a3', uid: '99887766', nombre: '99****66', volumen: 700 }] } });
    const sleeps = [];
    const fail = (uid) => uid === '99887766';
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store, fetchImpl: lbank(VOLS, { fail }), now: NOW, sleep: async (ms) => sleeps.push(ms) });
    assert.ok(sleeps.includes(RANKING.retryMs));
    assert.equal(out.filas.find((f) => f.uid === '99887766')?.volumen, 700);
    assert.ok(pendingLogs().some((l) => l.evento === 'ranking_incompleto' && l.datos.fallos === 1));
  });
  it('el reintento que sale bien cuenta', async () => {
    let n = 0;
    const fail = (uid) => uid === 'LBA7XK9Q2' && n++ === 0;
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store: memStore(), fetchImpl: lbank(VOLS, { fail }), now: NOW, sleep: noSleep });
    assert.equal(out.filas[0].volumen, 98000);
  });
  it('UID fuera de tu equipo en LBANK (no usó tu enlace): sin volumen, sin reintento y sin aviso', async () => {
    const calls = [];
    const sleeps = [];
    const notTeam = async (url) => {
      const p = Object.fromEntries(new URL(url).searchParams);
      calls.push(p);
      if ((p.openId || p.numOpenId) === '99887766') return Response.json({ result: 'false', error_code: 10086, msg: '返佣用户ID不存在或不是您团队下的合伙人，无权查询' });
      return lbank(VOLS)(url);
    };
    const store = memStore({ [RANKING.key]: { semana: LUNES, filas: [{ id: 'a3', uid: '99887766', volumen: 700 }] } });
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store, fetchImpl: notTeam, now: NOW, sleep: async (ms) => sleeps.push(ms) });
    assert.equal(calls.filter((c) => c.numOpenId === '99887766').length, 1, 'sin reintento');
    assert.ok(!sleeps.includes(RANKING.retryMs));
    assert.equal(out.filas.find((f) => f.uid === '99887766'), undefined, 'no se reutiliza su cifra');
    assert.ok(!pendingLogs().some((l) => l.evento === 'ranking_incompleto'), 'no es un fallo');
  });
  it('todos fuera del equipo: se guarda (vacío), no es «LBANK caído»', async () => {
    const msg = Response.json({ result: 'false', error_code: 10086, msg: '不是您团队下的合伙人' });
    const store = memStore({ [RANKING.key]: { semana: LUNES, filas: [{ id: 'a1', uid: '12345678', volumen: 5 }] } });
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store, fetchImpl: async () => msg.clone(), now: NOW, sleep: noSleep });
    assert.deepEqual(out.filas, []);
    assert.deepEqual(store.m.get(RANKING.key).filas, []);
  });
  it('la cifra de la semana pasada no se reutiliza', async () => {
    const store = memStore({ [RANKING.key]: { semana: LUNES - 7 * DAY, filas: [{ id: 'a3', uid: '99887766', volumen: 700 }] } });
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store, fetchImpl: lbank(VOLS, { fail: (u) => u === '99887766' }), now: NOW, sleep: noSleep });
    assert.equal(out.filas.find((f) => f.uid === '99887766'), undefined);
  });
  it('LBANK caído del todo: no pisa lo bueno que había', async () => {
    const good = { semana: LUNES, actualizado: NOW - HOUR, filas: [{ id: 'a1', uid: '12345678', nombre: 'Carlos', volumen: 5 }] };
    const store = memStore({ [RANKING.key]: good });
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store, fetchImpl: async () => { throw new Error('red'); }, now: NOW, sleep: noSleep });
    assert.deepEqual(store.m.get(RANKING.key), good);
    assert.deepEqual(out, good);
  });
  it('sin tiempo: para de preguntar y deja lo anterior de los que faltan', async () => {
    let t = 0;
    const clock = () => t;
    const calls = [];
    const store = memStore({ [RANKING.key]: { semana: LUNES, filas: [{ id: 'a4', uid: '55554444', volumen: 3 }] } });
    const sleep = async () => void (t += RANKING.budgetMs / 2 + 1);
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store, fetchImpl: lbank(VOLS, { calls }), now: NOW, sleep, clock });
    assert.equal(calls.length, 2);
    assert.equal(out.filas.find((f) => f.uid === '55554444')?.volumen, 3);
    assert.ok(pendingLogs().some((l) => l.evento === 'ranking_incompleto' && l.datos.sin_tiempo === 2));
  });
  it('volúmenes raros (negativo, texto, vacío) no rompen nada', async () => {
    const out = await buildRanking({ env: ENV, accounts: fakeAccounts(), store: memStore(), fetchImpl: lbank({ 12345678: -50, LBA7XK9Q2: 'abc', 99887766: '' }), now: NOW, sleep: noSleep });
    assert.deepEqual(out.filas.map((f) => f.volumen), [50]);
  });
  it('sin claves de LBANK o sin cuentas: error claro', async () => {
    await assert.rejects(buildRanking({ env: { SESSION_SECRET: ENV.SESSION_SECRET }, accounts: fakeAccounts(), store: memStore() }), /LBANK sin configurar/);
    await assert.rejects(buildRanking({ env: ENV, accounts: null, store: memStore() }), /sin cuentas/);
  });
});

describe('lo que ve cada socio (rankingView)', () => {
  const saved = { semana: LUNES, fin: LUNES + 7 * DAY, actualizado: NOW - 20 * 60_000, filas: [
    { id: 'a2', uid: 'LBA7XK9Q2', nombre: 'LB****Q2', volumen: 98000 },
    { id: 'a1', uid: '12345678', nombre: 'Carlos', volumen: 15200.5 },
    { id: 'a4', uid: '55554444', nombre: '55****44', volumen: 900 },
  ] };
  it('el top con puesto, nombre y volumen; su puesto y lo que le falta para subir', () => {
    const v = rankingView(saved, { acc: 'a1', uid: '12345678' }, NOW);
    assert.deepEqual(v.top.map((f) => [f.puesto, f.nombre, f.volumen, Boolean(f.yo)]), [[1, 'LB****Q2', 98000, false], [2, 'Carlos', 15200.5, true], [3, '55****44', 900, false]]);
    assert.deepEqual(v.yo, { puesto: 2, nombre: 'Carlos', volumen: 15200.5, faltan: 82799.5 });
    assert.equal(v.total, 3);
    assert.equal(v.fin, LUNES + 7 * DAY);
    assert.equal(v.atrasado, undefined);
  });
  it('el primero no tiene a nadie delante; quien no ha operado no tiene puesto', () => {
    assert.equal(rankingView(saved, { acc: 'a2' }, NOW).yo.faltan, 0);
    assert.equal(rankingView(saved, { acc: 'a9', uid: '11111111' }, NOW).yo, null);
    assert.equal(rankingView(saved, { uid: 'lba7xk9q2' }, NOW).yo.puesto, 1, 'sesión sin cuenta: por UID');
  });
  it('nunca salen UIDs enteros ni ids de cuenta', () => {
    const text = JSON.stringify(rankingView(saved, { acc: 'a1' }, NOW));
    for (const bad of ['LBA7XK9Q2', '12345678', '55554444', '"a1"', '"a2"', '"id"', '"uid"']) assert.ok(!text.includes(bad), bad);
  });
  it('solo los 50 primeros', () => {
    const many = { ...saved, filas: Array.from({ length: 80 }, (_, i) => ({ id: `x${i}`, uid: String(10000000 + i), nombre: `S${i}`, volumen: 1000 - i })) };
    const v = rankingView(many, { acc: 'x70' }, NOW);
    assert.equal(v.top.length, RANKING.top);
    assert.equal(v.total, 80);
    assert.equal(v.yo.puesto, 71);
    assert.equal(v.yo.faltan, 1);
  });
  it('de otra semana o sin datos: la semana empieza de cero', () => {
    for (const s of [null, { ...saved, semana: LUNES - 7 * DAY }, { semana: LUNES, filas: 'x' }]) {
      const v = rankingView(s, { acc: 'a1' }, NOW);
      assert.deepEqual([v.total, v.top, v.yo, v.semana], [0, [], null, LUNES]);
    }
  });
  it('más de 3 horas sin actualizar: atrasado', () => {
    assert.equal(rankingView({ ...saved, actualizado: NOW - 4 * HOUR }, {}, NOW).atrasado, true);
  });
});

describe('GET /api/ranking', () => {
  const saved = { semana: LUNES, actualizado: NOW - 600_000, filas: [{ id: 'acc-9', uid: '12345678', nombre: 'Carlos', volumen: 1234 }] };

  it('con sesión de socio: el ranking y su puesto (aunque no tenga depósito)', async () => {
    const store = memStore({ [RANKING.key]: saved });
    const res = await handleApi(req(token({ uid: '12345678', acc: 'acc-9', stats: { lifetime: 0 } })), ENV, { now: NOW, store });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.yo.puesto, 1);
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
    assert.ok(!JSON.stringify(body).includes('12345678'));
  });
  it('sin sesión o con una falsa: no_session', async () => {
    const store = memStore({ [RANKING.key]: saved });
    for (const t of [null, 'falso.token', createSession({ uid: '1' }, 'y'.repeat(40), NOW, 1)]) {
      const body = await (await handleApi(req(t), ENV, { now: NOW, store })).json();
      assert.deepEqual(body, { ok: false, code: 'no_session' });
    }
  });
  it('solo GET y solo desde nuestra web', async () => {
    assert.deepEqual(API_ROUTES['/api/ranking'], ['GET']);
    assert.equal((await handleApi(req(token({ uid: '1' }), { method: 'POST' }), ENV, { now: NOW })).status, 405);
    assert.equal((await handleApi(req(token({ uid: '1' }), { origin: 'https://otra.com' }), ENV, { now: NOW })).status, 403);
  });
  it('lee lo guardado como mucho una vez por minuto', async () => {
    let reads = 0;
    const store = { get: async () => (reads++, saved), set: async () => {} };
    const t = token({ uid: '12345678', acc: 'acc-9' });
    await handleApi(req(t), ENV, { now: NOW, store });
    await handleApi(req(t), ENV, { now: NOW + 30_000, store });
    assert.equal(reads, 1);
    await handleApi(req(t), ENV, { now: NOW + RANKING.cacheMs + 1, store });
    assert.equal(reads, 2);
  });
  it('si el almacén falla: lo último leído o vacío, nunca un error', async () => {
    const bad = { get: async () => { throw new Error('blobs'); } };
    const body = await (await handleApi(req(token({ uid: '1' })), ENV, { now: NOW, store: bad })).json();
    assert.deepEqual([body.ok, body.total, body.top], [true, 0, []]);
    assert.ok(pendingLogs().some((l) => l.evento === 'ranking_lectura_fallo'));
    resetState();
    const t = token({ uid: '12345678', acc: 'acc-9' });
    await handleApi(req(t), ENV, { now: NOW, store: memStore({ [RANKING.key]: saved }) });
    const again = await (await handleApi(req(t), ENV, { now: NOW + RANKING.cacheMs + 1, store: bad })).json();
    assert.equal(again.yo.puesto, 1);
  });
});

describe('tarea de cada hora (ranking-cron → ranking-job)', () => {
  it('cron a las :41; job en segundo plano con su ruta', async () => {
    const cron = readFileSync(new URL('../netlify/functions/ranking-cron.mjs', import.meta.url), 'utf8');
    const job = readFileSync(new URL('../netlify/functions/ranking-job.mjs', import.meta.url), 'utf8');
    assert.match(cron, /schedule: '41 \* \* \* \*'/);
    assert.match(job, /background: true, path: '\/api\/ranking-job'/);
    assert.match(job, /timingSafeEqual/);
  });
  it('la clave depende de SESSION_SECRET y no es la de los correos', async () => {
    const { mailJobKey } = await import('../src/correos.js');
    assert.notEqual(rankingJobKey(ENV), rankingJobKey({ SESSION_SECRET: 'y'.repeat(40) }));
    assert.notEqual(rankingJobKey(ENV), mailJobKey(ENV));
    assert.ok(rankingJobKey(ENV).length >= 40);
  });
  it('sin la clave buena, el job no hace nada', async () => {
    const saved = process.env;
    process.env = { ...saved, ...ENV, SUPABASE_URL: 'mem' };
    try {
      const { default: job } = await import('../netlify/functions/ranking-job.mjs');
      const r = await job(new Request('https://x/api/ranking-job', { method: 'POST', headers: { 'x-ranking-key': 'mala' } }));
      assert.equal(r, undefined);
      assert.ok(pendingLogs().some((l) => l.evento === 'ranking_sin_clave'));
    } finally {
      process.env = saved;
    }
  });
});
