import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState, API_ROUTES } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { memoryAccounts } from '../src/cuentas.js';
import { memoryStats } from '../src/estadisticas.js';
import { adminPanel, memberVolumes, panelRange, PANEL_MAX_DAYS } from '../src/panel.js';
import { RANKING } from '../src/ranking.js';

// Panel de administración (GET /api/admin/panel, src/panel.js): resumen y
// socios por día, semana o mes, con depósito y volumen de cada socio.
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_KEY: 'service', RESEND_API_KEY: 're_test' };
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 29, 12); // martes 29 dic, 13:00 en España (20:00 en China)
const ADMIN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, NOW, 8);
const lbDay = (y, m, d) => Date.UTC(y, m, d) - 8 * 3_600_000; // 00:00 de UTC+8
const WEEK = lbDay(2026, 11, 28); // lunes 28 dic en LBANK
const iso = (ms) => new Date(ms).toISOString();

function mapStore(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null), set: async (k, v) => m.set(k, structuredClone(v)) };
}

let accounts, stats, store, ids;
const get = (query = '', token = ADMIN, now = NOW) =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/panel${query}`, { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now, accounts, stats, store, ip: '9.9.9.9' }).then(async (r) => ({ status: r.status, headers: r.headers, ...(await r.json()) }));

beforeEach(async () => {
  resetState();
  accounts = memoryAccounts();
  stats = memoryStats();
  ids = {};
  await accounts.insert({ email: 'dueno@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0MASTER', verified: true, master: true, created_at: iso(NOW - 100 * DAY) });
  ids.activo = (await accounts.insert({ email: 'activo@example.com', pass_hash: 'secreto', exchange: 'lbank', uid: 'LBA0ACTIVO', verified: true, alias: 'Toro', foto_at: iso(NOW - DAY), mail_stage: 'activo', mail_stage_prev: 'operar', mail_changed_at: iso(NOW - 3_600_000), created_at: iso(NOW - 40 * DAY), verified_at: iso(NOW - 40 * DAY), last_login: iso(NOW - 3_600_000), cb_estado: 'pendiente' })).id;
  ids.bingx = (await accounts.insert({ email: 'bingx@example.com', pass_hash: 'x', exchange: 'bingx', uid: '12345678', verified: true, mail_stage: 'operar', mail_stage_prev: 'deposito', mail_changed_at: iso(NOW - 2 * DAY), created_at: iso(NOW - 5 * DAY), verified_at: iso(NOW - 5 * DAY) })).id;
  ids.sindep = (await accounts.insert({ email: 'sindep@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0SINDEP', verified: true, mail_stage: 'deposito', mail_optout: true, created_at: iso(NOW - 2 * 3_600_000), verified_at: iso(NOW - 3_600_000) })).id;
  ids.uid = (await accounts.insert({ email: 'uidmal@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0UIDMAL', verified: true, mail_stage: 'uid', created_at: iso(NOW - 60 * DAY) })).id;
  ids.nuevo = (await accounts.insert({ email: 'nuevo@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0NUEVO', verified: true, created_at: iso(NOW - 600_000), verified_at: iso(NOW - 300_000) })).id;
  ids.sin = (await accounts.insert({ email: 'sinconfirmar@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0SIN', verified: false, created_at: iso(NOW - DAY) })).id;
  store = mapStore({
    [RANKING.key]: { semana: WEEK, actualizado: NOW - 600_000, filas: [{ id: ids.activo, uid: 'LBA0ACTIVO', volumen: 800, total: 2500 }], vida: { LBA0ACTIVO: { id: ids.activo, total: 2500 } } },
    // Historial por días de LBANK (hasta ayer): 20 dic 1000 · 27 dic 500 · 28 dic 300.
    'v1/rk/LBA0ACTIVO': { days: { [lbDay(2026, 11, 20)]: 1000, [lbDay(2026, 11, 27)]: 500, [WEEK]: 300 } },
    // BingX (v1/bingx/bx:<uid>): 2 dic 7000 · 28 dic 1200 · hoy 300.
    'v1/bingx/bx:12345678': { days: { [lbDay(2026, 11, 2)]: 7000, [WEEK]: 1200, [lbDay(2026, 11, 29)]: 300 } },
  });
  await stats.add({ 'visitas:paginas': 40, 'visitas:entradas': 12, 'entradas:cuenta': 5, registros: 2, 'cashback:solicitudes': 1 }, NOW);
  await stats.add({ 'visitas:paginas': 7, registros: 1, 'entradas:cuenta': 2 }, NOW - DAY);
  await stats.add({ 'visitas:paginas': 100 }, NOW - 9 * DAY);
});

describe('periodo del panel (día, semana, mes)', () => {
  it('día: hoy, ayer y una fecha; anterior y siguiente (nunca pasa de hoy)', () => {
    let r = panelRange('dia', null, NOW);
    assert.deepEqual([r.desde, r.hasta, r.nombre, r.anterior, r.siguiente, r.dias], ['2026-12-29', '2026-12-29', 'Hoy', '2026-12-28', null, ['2026-12-29']]);
    r = panelRange('dia', '2026-12-28', NOW);
    assert.deepEqual([r.nombre, r.siguiente], ['Ayer', '2026-12-29']);
    assert.equal(panelRange('dia', '2026-12-01', NOW).nombre, '1 dic');
  });
  it('semana: de lunes a domingo; los días, solo hasta hoy', () => {
    const r = panelRange('semana', null, NOW);
    assert.deepEqual([r.desde, r.hasta, r.nombre, r.anterior, r.siguiente], ['2026-12-28', '2027-01-03', 'Esta semana', '2026-12-21', null]);
    assert.deepEqual(r.dias, ['2026-12-28', '2026-12-29']);
    const old = panelRange('semana', '2026-12-23', NOW);
    assert.deepEqual([old.desde, old.hasta, old.nombre, old.siguiente, old.dias.length], ['2026-12-21', '2026-12-27', '21 dic – 27 dic', '2026-12-28', 7]);
    // Domingo: es de la semana que empezó el lunes anterior.
    assert.equal(panelRange('semana', '2026-12-27', NOW).desde, '2026-12-21');
  });
  it('mes: del 1 al último día; cambio de año', () => {
    const r = panelRange('mes', null, NOW);
    assert.deepEqual([r.desde, r.hasta, r.nombre, r.anterior, r.siguiente, r.dias.length], ['2026-12-01', '2026-12-31', 'Este mes · Diciembre 2026', '2026-11-01', null, 29]);
    const feb = panelRange('mes', '2026-02-10', NOW);
    assert.deepEqual([feb.desde, feb.hasta, feb.nombre, feb.dias.length, feb.siguiente], ['2026-02-01', '2026-02-28', 'Febrero 2026', 28, '2026-03-01']);
    assert.equal(panelRange('mes', '2026-01-15', NOW).anterior, '2025-12-01');
    assert.ok(panelRange('mes', '2026-03-15', NOW).dias.length <= PANEL_MAX_DAYS);
  });
  it('datos raros: vista desconocida → día; fecha mala, imposible o futura → hoy', () => {
    for (const [v, f] of [['año', null], ['dia', '2026-13-40'], ['dia', '2026-02-30'], ['dia', '2027-05-01'], ['dia', 'hola'], ['dia', '1999-01-01'], [undefined, 42]]) {
      const r = panelRange(v, f, NOW);
      assert.deepEqual([r.vista, r.fecha], ['dia', '2026-12-29'], `${v} ${f}`);
    }
  });
});

describe('panel de administración (GET /api/admin/panel)', () => {
  it('solo con la sesión de administración (ni sin sesión ni con la de un socio)', async () => {
    assert.equal((await get('', null)).status, 401);
    const member = createSession({ uid: 'LBA0ACTIVO', acc: ids.activo, stats: {} }, ENV.SESSION_SECRET, NOW);
    assert.equal((await get('', member)).code, 'no_session');
    assert.deepEqual(API_ROUTES['/api/admin/panel'], ['GET']);
  });

  it('totales de ahora: cuentas de la web, confirmadas, con y sin depósito, operan… (sin la master)', async () => {
    const r = await get();
    assert.equal(r.ok, true);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const t = r.panel.totales;
    assert.deepEqual(
      [t.cuentas, t.confirmados, t.sinConfirmar, t.conDeposito, t.sinDeposito, t.uidMal, t.operan, t.sinOperar, t.sinRevisar, t.lbank, t.bingx, t.conAlias, t.conFoto, t.bajasEmails, t.cashbackPendiente],
      [6, 5, 1, 2, 2, 1, 1, 1, 1, 4, 1, 1, 1, 1, 1],
    );
    const text = JSON.stringify(r.panel);
    assert.ok(!text.includes('dueno@example.com'), 'sin la cuenta master');
    assert.ok(!text.includes('secreto') && !/pass_hash|verify_hash|reset_hash/.test(text), 'sin contraseñas ni enlaces');
    assert.deepEqual(r.panel.embudo, [['Cuenta creada', 6], ['Email confirmado', 5], ['UID validado', 3], ['Con depósito', 2], ['Ha operado', 1]]);
  });

  it('hoy: lo nuevo, visitas, entradas y el volumen de hoy (lo que falta del de la semana)', async () => {
    const p = (await get()).panel;
    const e = p.enPeriodo;
    assert.deepEqual([e.cuentas, e.confirmados, e.depositos, e.primeras, e.paginas, e.visitas, e.entradas, e.registros, e.cashback, e.activos], [2, 2, 0, 1, 40, 12, 5, 2, 1, 1]);
    assert.equal(e.volumen, 500 + 300, 'LBANK: 800 de la semana − 300 del lunes; BingX: 300 de hoy');
    assert.equal(e.operaron, 2);
    const toro = p.socios.find((s) => s.alias === 'Toro');
    assert.deepEqual([toro.volumen, toro.vida, toro.rango, toro.deposito, toro.fase, toro.cashback, toro.foto, toro.cambio], [500, 2500, 'Hierro V', true, 'activo', 'pendiente', true, 'Depositó, sin operar → Opera']);
    assert.equal(p.volumenActualizado, NOW - 600_000);
  });

  it('semana, mes y un día pasado: el volumen de esos días', async () => {
    const vol = async (q) => (await get(q)).panel.socios.find((s) => s.alias === 'Toro').volumen;
    assert.equal(await vol('?vista=semana'), 800);
    assert.equal(await vol('?vista=dia&fecha=2026-12-28'), 300);
    assert.equal(await vol('?vista=dia&fecha=2026-12-27'), 500);
    assert.equal(await vol('?vista=semana&fecha=2026-12-23'), 500);
    assert.equal(await vol('?vista=mes'), 2300);
    assert.equal(await vol('?vista=mes&fecha=2026-11-10'), 0);
    const mes = (await get('?vista=mes')).panel;
    assert.equal(mes.serie.length, 29);
    assert.deepEqual(mes.serie.find((d) => d.dia === '2026-12-20'), { dia: '2026-12-20', cuentas: 0, paginas: 100, volumen: 1000 });
    assert.equal(mes.enPeriodo.paginas, 147);
    assert.equal(mes.enPeriodo.depositos, 1, 'BingX depositó el 27');
    assert.equal(mes.enPeriodo.cuentas, 4);
  });

  it('BingX: el volumen de cada socio por días (hoy, semana, mes) y su rango', async () => {
    const bx = async (q) => (await get(q)).panel.socios.find((s) => s.email === 'bingx@example.com');
    let b = await bx('');
    assert.deepEqual([b.exchange, b.volumen, b.vida, b.rango, b.deposito], ['BingX', 300, 8500, 'Hierro V', true]);
    assert.equal((await bx('?vista=semana')).volumen, 1500);
    assert.equal((await bx('?vista=mes')).volumen, 8500);
    assert.equal((await bx('?vista=dia&fecha=2026-12-28')).volumen, 1200);
    const p = (await get('?vista=mes')).panel;
    assert.equal(p.enPeriodo.volumen, 2300 + 8500, 'el volumen del periodo suma LBANK y BingX');
    assert.equal(p.enPeriodo.operaron, 2);
    assert.equal(p.serie.find((d) => d.dia === '2026-12-02').volumen, 7000);
    assert.equal(p.totales.vida, 2500 + 8500);
  });

  it('BingX sin historial guardado: 0; sin confirmar: sin datos', async () => {
    store.m.delete('v1/bingx/bx:12345678');
    const b = (await get()).panel.socios.find((s) => s.email === 'bingx@example.com');
    assert.deepEqual([b.volumen, b.vida], [0, 0]);
  });

  it('cada socio: fase, depósito, sin confirmar sin datos del exchange', async () => {
    const by = Object.fromEntries((await get()).panel.socios.map((s) => [s.email, s]));
    assert.deepEqual([by['bingx@example.com'].exchange, by['bingx@example.com'].deposito], ['BingX', true]);
    assert.deepEqual([by['sindep@example.com'].deposito, by['sindep@example.com'].volumen, by['sindep@example.com'].rango, by['sindep@example.com'].bajaEmails, by['sindep@example.com'].nuevo], [false, 0, null, true, true]);
    assert.deepEqual([by['uidmal@example.com'].fase, by['uidmal@example.com'].deposito], ['uid', false]);
    assert.deepEqual([by['nuevo@example.com'].fase, by['nuevo@example.com'].deposito], [null, null]);
    assert.deepEqual([by['sinconfirmar@example.com'].fase, by['sinconfirmar@example.com'].confirmado, by['sinconfirmar@example.com'].volumen, by['sinconfirmar@example.com'].deposito], ['sin_confirmar', false, null, null]);
  });

  it('sin el ranking guardado: LBANK «null», BingX sí; con el almacén caído: todo «null»', async () => {
    store = mapStore({ 'v1/bingx/bx:12345678': { days: { [lbDay(2026, 11, 29)]: 300 } } });
    let p = (await get()).panel;
    assert.equal(p.volumenOk, true);
    assert.ok(p.socios.filter((s) => s.exchange === 'LBANK').every((s) => s.volumen === null));
    assert.equal(p.socios.find((s) => s.exchange === 'BingX').volumen, 300);
    resetState();
    store = mapStore();
    store.get = async (k) => (k === RANKING.key ? null : Promise.reject(new Error('x')));
    p = (await get()).panel;
    assert.equal(p.volumenOk, false);
    assert.equal(p.enPeriodo.volumen, null);
    assert.ok(p.socios.every((s) => s.volumen === null));
    assert.equal(p.totales.cuentas, 6);
    resetState();
    store = { get: async () => { throw new Error('blobs caído'); }, set: async () => {} };
    p = (await get()).panel;
    assert.equal(p.volumenOk, false);
    assert.equal(p.totales.confirmados, 5);
  });

  it('un historial que no se lee: ese socio a 0, los demás bien', async () => {
    const r = await memberVolumes({ accounts: await accounts.all(), store: { get: async (k) => (k === RANKING.key ? store.get(k) : Promise.reject(new Error('x'))) }, now: NOW });
    assert.equal(r.ok, true);
    assert.equal(r.byId.get(ids.activo).vida, 2500);
  });

  it('la semana del ranking ya pasada: no suma nada a hoy', async () => {
    const saved = await store.get(RANKING.key);
    await store.set(RANKING.key, { ...saved, semana: WEEK - 7 * DAY });
    const p = (await get()).panel;
    assert.equal(p.socios.find((s) => s.alias === 'Toro').volumen, 0);
  });

  it('30 s en memoria por periodo; otro periodo, otra respuesta', async () => {
    const first = (await get()).panel.totales.cuentas;
    await accounts.insert({ email: 'otro@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0OTRO', verified: false, created_at: iso(NOW) });
    assert.equal((await get()).panel.totales.cuentas, first);
    assert.equal((await get('?vista=semana')).panel.totales.cuentas, first + 1);
    assert.equal((await get('', ADMIN, NOW + 31_000)).panel.totales.cuentas, first + 1);
  });

  it('sin base de datos: 503', async () => {
    const r = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/panel', { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${ADMIN}` } }), { ...ENV, SUPABASE_URL: '' }, { now: NOW, stats, store, ip: '9.9.9.9' });
    assert.equal(r.status, 503);
  });

  it('adminPanel sin contadores ni almacén', async () => {
    const p = await adminPanel({ accounts, stats: null, store: null, now: NOW, vista: 'semana' });
    assert.equal(p.enPeriodo.paginas, 0);
    assert.equal(p.volumenOk, false);
  });
});
