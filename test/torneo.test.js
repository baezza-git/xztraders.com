import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { buildRanking, handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { TOURNAMENT_CONFIG } from '../src/torneo/config.js';
import { buildWeek, finalResultsAt, maskUids, rankTraders, volumeDropError, weekBounds, weekIdOf, weekRules } from '../src/torneo/lib.js';
import { KEYS, readAdmin, readRanking, readTournament, runJob } from '../src/torneo/job.js';

const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8; // inicio del día de LBANK (UTC+8)
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://socios.xztraders.com' };

function memoryStore() {
  const map = new Map();
  return { map, get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : null), set: async (k, v) => map.set(k, structuredClone(v)) };
}

// Sin las semanas ya publicadas (para probar la actualización desde cero).
function emptyStore() {
  const store = memoryStore();
  store.map.set(KEYS.index, []);
  return store;
}

// LBANK simulado: equipo y volumen por día de cada miembro.
function fakeLBank(team, days, calls = []) {
  return async (url) => {
    const u = new URL(url);
    const p = Object.fromEntries(u.searchParams);
    calls.push(u.pathname);
    let data;
    if (u.pathname.endsWith('/invite/user/team/list')) data = Number(p.start) === 0 ? team : [];
    else {
      data = Object.entries(days[p.openId] || {})
        .filter(([d]) => Number(d) >= Number(p.startTime) && Number(d) <= Number(p.endTime))
        .map(([d, v]) => ({ statsDate: Number(d), tradeAmt: String(v) }));
    }
    return Response.json({ result: 'true', error_code: 0, data });
  };
}

const TEAM = [
  { openId: 'LBA0000001', directInvitation: true, transaction: true },
  { openId: 'LBA0000002', directInvitation: true, transaction: true },
  { openId: 'LBA9990002', directInvitation: true, transaction: true }, // mismo final que el anterior
  { openId: 'LBA0000004', directInvitation: true, transaction: false }, // nunca ha operado
  { openId: 'LBA0000005', directInvitation: false, transaction: true }, // de otro del equipo
];

describe('torneo: clasificación y UID', () => {
  it('ordena por volumen, sin volumen no hay puesto y los premios van por puesto', () => {
    const r = rankTraders([{ uid: 'a', volumen: 5 }, { uid: 'b', volumen: 0 }, { uid: 'c', volumen: 9 }, { uid: 'd', volumen: 5 }], [100, 70]);
    assert.deepEqual(r.map((t) => [t.uid, t.puesto, t.premio]), [['c', 1, 100], ['a', 2, 70], ['d', 3, 0]]);
  });

  it('oculta los UID y enseña un carácter más solo a los que coinciden', () => {
    assert.deepEqual(maskUids(['LBA0H14090', 'LBA1112577', 'LBA9992577']), ['LBA***4090', 'LBA***12577', 'LBA***92577']);
  });

  it('semanas de lunes a domingo en UTC+8 y resultados el lunes a las 09:00 de Madrid', () => {
    assert.equal(weekIdOf(Date.UTC(2026, 9, 28, 12)), '2026-S44');
    assert.equal(weekIdOf(Date.UTC(2026, 10, 1, 15, 59)), '2026-S44'); // domingo 23:59 en UTC+8
    assert.equal(weekIdOf(Date.UTC(2026, 10, 1, 16, 0)), '2026-S45');
    assert.deepEqual(weekBounds('2026-S44'), { from: day(2026, 10, 26), to: day(2026, 11, 2) - 1 });
    assert.equal(finalResultsAt('2026-S44', TOURNAMENT_CONFIG), Date.UTC(2026, 10, 2, 8)); // 09:00 CET
    assert.equal(finalResultsAt('2026-S30', TOURNAMENT_CONFIG), Date.UTC(2026, 6, 27, 7)); // 09:00 CEST
  });

  it('una semana publicada: UID ocultos para los socios y completos aparte para pagar', () => {
    const { week, full } = buildWeek([{ uid: 'LBA0000001', volumen: 10 }, { uid: 'LBA0000002', volumen: 0 }], { id: '2026-S44', config: TOURNAMENT_CONFIG, provisional: false, now: 0 });
    assert.equal(week.estado, 'finalizada');
    assert.deepEqual(week.participantes.map((p) => [p.puesto, p.uid, p.premio]), [[1, 'LBA***0001', 100], [null, 'LBA***0002', 0]]);
    assert.deepEqual(full, [{ puesto: 1, uid: 'LBA0000001', uidOculto: 'LBA***0001', volumen: 10, premio: 100 }]);
    assert.ok(!JSON.stringify(week).includes('LBA0000001'));
  });

  it('premios de cada semana: S46 especiales, antes los anteriores y desde la S47 los nuevos con mínimo', () => {
    assert.deepEqual(weekRules(TOURNAMENT_CONFIG, '2026-S45'), { premios: [100, 70, 50, 20, 10], minimo: 0, especiales: false });
    assert.deepEqual(weekRules(TOURNAMENT_CONFIG, '2026-S46'), { premios: [160, 110, 80, 30, 20], minimo: 0, especiales: true });
    assert.deepEqual(weekRules(TOURNAMENT_CONFIG, '2026-S47'), { premios: [180, 100, 60, 40, 20], minimo: 100_000, especiales: false });
    assert.deepEqual(weekRules(TOURNAMENT_CONFIG, '2027-S01').premios, [180, 100, 60, 40, 20]);
  });

  it('desde la S47, quien no llega a 100.000 USDT no cobra aunque quede entre los 5 primeros', () => {
    const traders = [{ uid: 'LBA0000001', volumen: 250_000 }, { uid: 'LBA0000002', volumen: 100_000 }, { uid: 'LBA0000003', volumen: 99_999 }, { uid: 'LBA0000004', volumen: 5_000 }];
    const { week, full } = buildWeek(traders, { id: '2026-S47', config: TOURNAMENT_CONFIG, provisional: true, now: 0 });
    assert.deepEqual(week.participantes.map((p) => [p.puesto, p.premio]), [[1, 180], [2, 100], [3, 0], [4, 0]]);
    assert.equal(week.volumen_minimo_premio, 100_000);
    assert.deepEqual(full.map((p) => p.premio), [180, 100, 0, 0]);
    // La S46 (especial) no tiene mínimo.
    const s46 = buildWeek(traders, { id: '2026-S46', config: TOURNAMENT_CONFIG, provisional: true, now: 0 }).week;
    assert.deepEqual(s46.participantes.map((p) => p.premio), [160, 110, 80, 30]);
    assert.equal(s46.premios_especiales, true);
  });

  it('no publica si el volumen total baja más de un 10 %', () => {
    assert.match(volumeDropError([{ volumen: 80 }], { volumen_total: 100 }), /ha bajado/);
    assert.equal(volumeDropError([{ volumen: 95 }], { volumen_total: 100 }), null);
  });
});

describe('torneo: actualización diaria y cierre', () => {
  const sleep = async () => {};
  const wed = Date.UTC(2026, 9, 28, 20); // miércoles, tras las 19:00 UTC
  const days = {
    LBA0000001: { [day(2026, 10, 26)]: 1000, [day(2026, 10, 27)]: 500 },
    LBA0000002: { [day(2026, 10, 27)]: 2000, [day(2026, 10, 28)]: 1000 },
    LBA9990002: { [day(2026, 10, 26)]: 200 },
    LBA0000005: { [day(2026, 10, 27)]: 9e6 },
  };

  it('recupera de LBANK los UID completos de las semanas cerradas que no los tenían, sin tocar lo publicado', async () => {
    const store = memoryStore(); // con las semanas de la web antigua (solo UID ocultos)
    const before = structuredClone((await readTournament(store)).semanas.find((w) => w.id === '2026-S43'));
    const withS43 = { ...days, LBA0000002: { ...days.LBA0000002, [day(2026, 10, 20)]: 700 }, LBA0000001: { ...days.LBA0000001, [day(2026, 10, 25)]: 300 } };
    const r = await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, withS43), now: wed, action: 'update', sleep });
    assert.ok(r.log.some((l) => l.startsWith('2026-S43: UID completos recuperados')), r.log.join(' '));
    assert.deepEqual((await store.get(KEYS.full('2026-S43'))).map((p) => [p.puesto, p.uid, p.volumen, p.premio]), [
      [1, 'LBA0000002', 700, 100],
      [2, 'LBA0000001', 300, 70],
    ]);
    assert.deepEqual((await readTournament(store)).semanas.find((w) => w.id === '2026-S43'), before);
    const admin = (await readAdmin(store)).weeks.find((w) => w.id === '2026-S43');
    assert.equal(admin.clasificacion[0].uid, 'LBA0000002');
    assert.ok(!JSON.stringify(await readTournament(store)).includes('LBA0000002')); // la web sigue sin UID completos
  });

  it('la primera vez copia las semanas que ya estaban publicadas', async () => {
    const store = memoryStore();
    const data = await readTournament(store);
    assert.deepEqual(data.semanas.map((w) => w.id), ['2026-S44', '2026-S43', '2026-S42', '2026-S41', '2026-S40']);
  });

  it('actualiza la semana en curso una vez al día, solo con los invitados directos', async () => {
    const store = emptyStore();
    const calls = [];
    const r = await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days, calls), now: wed, sleep });
    assert.equal(r.ok, true, r.log?.join(' '));
    const week = await store.get(KEYS.week('2026-S44'));
    assert.equal(week.estado, 'en_curso');
    assert.deepEqual(week.participantes.map((p) => [p.puesto, p.uid, p.volumen, p.premio]), [
      [1, 'LBA***00002', 3000, 100],
      [2, 'LBA***0001', 1500, 70],
      [3, 'LBA***90002', 200, 50],
      [null, 'LBA***0004', 0, 0],
    ]);
    assert.equal(calls.filter((c) => c.endsWith('/trade/user')).length, 3); // ni el que no opera ni el indirecto
    assert.equal((await store.get(KEYS.full('2026-S44')))[0].uid, 'LBA0000002');
    assert.equal((await readTournament(store)).semanas[0].volumen_total, 4700);
    // Una hora después ya no toca.
    assert.deepEqual(await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days), now: wed + 3_600_000, sleep }), { skipped: 'nothing-due' });
  });

  it('si LBANK aún no tiene el último día, lo reintenta (como mucho 2 veces)', async () => {
    const store = emptyStore();
    const early = { LBA0000001: { [day(2026, 10, 26)]: 1000 } };
    await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, early), now: wed, sleep });
    assert.equal((await store.get(KEYS.state)).dailyRetries, 1);
    const r = await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days), now: wed + 3_600_000, sleep });
    assert.equal(r.ok, true);
    assert.equal((await store.get(KEYS.state)).dailyRetries, 0);
  });

  it('el lunes a las 09:00 de Madrid cierra la semana anterior con sus ganadores', async () => {
    const store = emptyStore();
    const monday = Date.UTC(2026, 10, 2, 8, 7);
    const withSunday = { ...days, LBA0000001: { ...days.LBA0000001, [day(2026, 11, 1)]: 50 } };
    const r = await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, withSunday), now: monday, sleep });
    assert.equal(r.ok, true, r.log?.join(' '));
    const closed = await store.get(KEYS.week('2026-S44'));
    assert.equal(closed.estado, 'finalizada');
    assert.equal(closed.participantes[1].volumen, 1550);
    assert.equal((await store.get(KEYS.week('2026-S45'))).estado, 'en_curso');
  });

  it('sin datos del domingo no cierra todavía (salvo forzando)', async () => {
    const store = emptyStore();
    const monday = Date.UTC(2026, 10, 2, 8, 7);
    await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days), now: monday, sleep });
    assert.equal((await store.get(KEYS.week('2026-S44'))).estado, 'en_curso');
    await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days), now: monday + 3_600_000, sleep, action: 'close', force: true });
    assert.equal((await store.get(KEYS.week('2026-S44'))).estado, 'finalizada');
  });

  it('no publica si LBANK devuelve el equipo vacío o el volumen baja mucho', async () => {
    const store = memoryStore();
    const empty = await runJob({ env: ENV, store, fetchImpl: fakeLBank([], days), now: wed, sleep });
    assert.equal(empty.ok, false);
    assert.equal((await store.get(KEYS.state)).lastResult, 'error');
    const seeded = (await store.get(KEYS.week('2026-S44'))).volumen_total;
    const low = await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, { LBA0000001: { [day(2026, 10, 27)]: 10 } }), now: wed + 60_000, sleep, action: 'update' });
    assert.match(low.log.join(' '), /ha bajado/);
    assert.equal((await store.get(KEYS.week('2026-S44'))).volumen_total, seeded);
  });

  it('guarda el ranking del mes con el volumen desde el día 1 (solo invitados directos y con volumen)', async () => {
    const store = emptyStore();
    const withOct = { ...days, LBA0000001: { ...days.LBA0000001, [day(2026, 10, 2)]: 5000, [day(2026, 9, 30)]: 99999 } };
    await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, withOct), now: wed, sleep });
    const r = await readRanking(store, wed);
    assert.equal(r.mes, '2026-10');
    assert.equal(r.miembros, 4);
    assert.deepEqual(r.traders, [
      { uid: 'LBA0000001', volumen: 6500 }, // 5000 + 1000 + 500 (el 30 de septiembre no cuenta)
      { uid: 'LBA0000002', volumen: 3000 },
      { uid: 'LBA9990002', volumen: 200 },
    ]);
  });

  it('si falta el ranking del mes, lo calcula en la siguiente pasada aunque no toque la actualización diaria', async () => {
    const store = emptyStore();
    await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days), now: wed, sleep });
    store.map.delete(KEYS.ranking('2026-10'));
    const r = await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days), now: wed + 3_600_000, sleep });
    assert.equal(r.ok, true);
    assert.ok((await readRanking(store, wed)).traders.length > 0);
  });

  it('no arranca dos veces a la vez', async () => {
    const store = emptyStore();
    await store.set(KEYS.state, { running: wed - 60_000 });
    assert.deepEqual(await runJob({ env: ENV, store, fetchImpl: fakeLBank(TEAM, days), now: wed, sleep }), { skipped: 'running' });
  });
});

describe('ranking de la comunidad', () => {
  const data = { mes: '2026-12', desde: Date.UTC(2026, 11, 1) - H8, actualizado: 0, miembros: 10, traders: [
    { uid: 'LBA0000001', volumen: 9000 },
    { uid: 'LBA0000002', volumen: 5000 },
    { uid: 'LBA0000003', volumen: 3000 },
    { uid: 'LBA0000004', volumen: 1000 },
  ] };

  it('el puesto del socio con su volumen más reciente, y lo que le falta para subir', () => {
    const r = buildRanking(data, { uid: 'LBA0000003', volume: 4000 });
    assert.equal(r.yo.puesto, 3);
    assert.equal(r.yo.volumen, 4000);
    assert.deepEqual(r.yo.siguiente, { puesto: 2, falta: 1001 });
    assert.equal(r.total, 4);
    assert.equal(r.yo.top, 75);
    assert.equal(r.cierre, Date.UTC(2027, 0, 1) - H8);
    // Sin UID completos y el suyo, ni oculto
    assert.ok(!JSON.stringify(r).includes('LBA0000001'));
    assert.deepEqual(r.top.map((t) => [t.puesto, t.uid, t.volumen, !!t.yo]), [
      [1, 'LBA***0001', 9000, false],
      [2, 'LBA***0002', 5000, false],
      [3, null, 4000, true],
      [4, 'LBA***0004', 1000, false],
    ]);
  });

  it('sin volumen este mes no tiene puesto; con más que nadie, el primero', () => {
    const none = buildRanking(data, { uid: 'LBA0000099', volume: 0 });
    assert.equal(none.yo.puesto, null);
    assert.deepEqual(none.yo.siguiente, { puesto: 5, falta: 1 });
    assert.deepEqual(none.cerca, []);
    const first = buildRanking(data, { uid: 'LBA0000099', volume: 20000 });
    assert.equal(first.yo.puesto, 1);
    assert.equal(first.yo.siguiente, null);
    assert.equal(first.total, 5);
  });

  it('/api/ranking: sesión, depósito y solo LBANK', async () => {
    resetState();
    const store = { get: async (k) => (k === KEYS.ranking('2026-12') ? data : null), set: async () => {} };
    const now = Date.UTC(2026, 11, 7, 12);
    const call = async (stats) => {
      const token = stats && createSession({ uid: 'LBA0000004', at: now, stats }, ENV.SESSION_SECRET, now);
      const res = await handleApi(new Request('https://xztraders-socios.netlify.app/api/ranking', { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now, tournamentStore: store });
      return res.json();
    };
    assert.deepEqual(await call(null), { ok: false, code: 'no_session' });
    assert.deepEqual(await call({ deposit: { ok: false, amount: 0 } }), { ok: false, code: 'no_deposit' });
    assert.deepEqual(await call({ exchange: 'bingx', deposit: { ok: true } }), { ok: false, code: 'lbank_only' });
    const body = await call({ deposit: { ok: true }, month: 6000, monthStart: data.desde });
    assert.equal(body.ok, true);
    assert.equal(body.ranking.yo.puesto, 2);
  });
});

describe('torneo: API', () => {
  beforeEach(() => resetState());
  const req = (path, { method = 'GET', token, key, body } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (key) headers.Authorization = `Bearer ${key}`;
    return new Request(`https://xztraders-socios.netlify.app${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  };
  const call = async (r, env = ENV, opts = {}) => {
    const res = await handleApi(r, env, { now: Date.UTC(2026, 9, 28), ...opts });
    return { status: res.status, body: await res.json() };
  };
  const ADMIN = ENV;
  const ADMIN_TOKEN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, Date.UTC(2026, 9, 28), 8);

  it('/api/torneo solo con sesión', async () => {
    assert.equal((await call(req('/api/torneo'))).body.code, 'no_session');
    const token = createSession({ uid: 'LBA1', stats: {} }, ENV.SESSION_SECRET, Date.UTC(2026, 9, 28));
    const { body } = await call(req('/api/torneo', { token }), ENV, { tournamentStore: memoryStore() });
    assert.equal(body.ok, true);
    assert.equal(body.torneo.semanas[0].id, '2026-S44');
    assert.deepEqual(body.torneo.config.premios, [180, 100, 60, 40, 20]);
    assert.equal(body.torneo.config.volumen_minimo_premio, 100_000);
  });

  it('administración: sin secreto, sin sesión, con sesión de socio y con la de administración', async () => {
    assert.equal((await call(req('/api/admin/torneo', { key: 'x' }), { ...ENV, SESSION_SECRET: '' })).body.code, 'admin_not_configured');
    assert.equal((await call(req('/api/admin/torneo', { key: 'mala' }))).body.code, 'no_session');
    // Una sesión de socio (aunque sea master) no vale: se firma aparte.
    const member = createSession({ uid: 'LBA1', acc: 'acc-1', master: true, adm: 1, stats: {} }, ENV.SESSION_SECRET, Date.UTC(2026, 9, 28));
    assert.equal((await call(req('/api/admin/torneo', { key: member }))).status, 401);
    // Caducada (8 horas).
    assert.equal((await call(req('/api/admin/torneo', { key: ADMIN_TOKEN }), ADMIN, { now: Date.UTC(2026, 9, 28, 9) })).status, 401);
    const ok = await call(req('/api/admin/torneo', { key: ADMIN_TOKEN }), ADMIN, { ip: '1.1.1.1', tournamentStore: memoryStore() });
    assert.equal(ok.body.ok, true);
    const s43 = ok.body.weeks.find((w) => w.id === '2026-S43');
    assert.equal(s43.ganadores.length, 5);
    assert.equal(s43.ganadores[0].premio, 100);
  });

  it('administración: los botones lanzan la actualización', async () => {
    const started = [];
    const triggerJob = async (a) => started.push(a);
    const r = await call(req('/api/admin/torneo', { method: 'POST', key: ADMIN_TOKEN, body: { action: 'close', force: true } }), ADMIN, { triggerJob });
    assert.equal(r.status, 202);
    assert.deepEqual(started, [{ action: 'close', force: true }]);
    assert.equal((await call(req('/api/admin/torneo', { method: 'POST', key: ADMIN_TOKEN, body: { action: 'borrar' } }), ADMIN, { triggerJob })).status, 400);
  });
});
