import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { memoryAccounts } from '../src/cuentas.js';
import { memoryStats } from '../src/estadisticas.js';

// Estadísticas en directo del panel de admin (GET /api/admin/estadisticas, src/informe.js liveStats).
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_KEY: 'service', RESEND_API_KEY: 're_test' };
const NOW = Date.UTC(2026, 11, 24, 16); // 24 dic, 17:00 en España
const DAY = 86_400_000;
const ADMIN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, NOW, 8);
let accounts, stats;

const get = (query = '', token = ADMIN, now = NOW) =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/estadisticas${query}`, { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now, accounts, stats, ip: '9.9.9.9' }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

describe('estadísticas en directo (admin)', () => {
  beforeEach(async () => {
    resetState();
    accounts = memoryAccounts();
    stats = memoryStats();
    const iso = (ms) => new Date(ms).toISOString();
    await accounts.insert({ email: 'dueno@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0MASTER', verified: true, master: true, created_at: iso(NOW - 100 * DAY) });
    await accounts.insert({ email: 'viejo@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0VIEJO', verified: true, mail_stage: 'activo', created_at: iso(NOW - 40 * DAY) });
    await accounts.insert({ email: 'semana@example.com', pass_hash: 'x', exchange: 'bingx', uid: '12345678', verified: true, mail_stage: 'deposito', created_at: iso(NOW - 3 * DAY) });
    await accounts.insert({ email: 'hoy@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0HOY', verified: true, mail_stage: 'operar', mail_stage_prev: 'deposito', mail_changed_at: iso(NOW - 3_600_000), created_at: iso(NOW - 2 * 3_600_000), verified_at: iso(NOW - 3_600_000) });
    await accounts.insert({ email: 'sinconfirmar@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0SIN', verified: false, created_at: iso(NOW - 600_000) });
    await stats.add({ 'visitas:paginas': 40, 'visitas:entradas': 12, 'visitas:publicas': 30, 'visitas:socios': 10, 'pagina:/': 25, 'pagina:/socios/': 10, registros: 2, verificaciones: 1, 'embudo:bienvenida': 8 }, NOW);
    await stats.add({ 'visitas:paginas': 7, registros: 1 }, NOW - DAY);
  });

  it('solo con la sesión de administración', async () => {
    assert.equal((await get('', null)).code, 'no_session');
    const member = createSession({ uid: 'LBA0VIEJO', acc: 'x', stats: {} }, ENV.SESSION_SECRET, NOW);
    assert.equal((await get('', member)).code, 'no_session');
  });

  it('hoy: totales, lo de hoy, visitas, embudo y la serie de 14 días', async () => {
    const r = await get();
    assert.equal(r.ok, true);
    const e = r.estadisticas;
    assert.equal(e.cuando, 'hoy');
    assert.equal(e.dia, '2026-12-24');
    // Socios: confirmados y sin la master.
    assert.equal(e.totales.socios, 3);
    assert.equal(e.totales.sinConfirmar, 1);
    assert.equal(e.totales.depositados, 2);
    assert.equal(e.totales.nuevos7, 2);
    assert.equal(e.totales.nuevos30, 2);
    assert.deepEqual(e.totales.exchanges, [['LBANK', 2], ['BingX', 1]]);
    assert.equal(e.periodo.registros, 2);
    assert.equal(e.periodo.confirmados, 1);
    assert.equal(e.periodo.depositosNuevos, 1);
    assert.deepEqual(e.registrados.map((a) => a.email).sort(), ['hoy@example.com', 'sinconfirmar@example.com']);
    assert.ok(!JSON.stringify(e).includes('dueno@example.com'));
    assert.equal(e.visitas.paginas, 40);
    assert.deepEqual(e.visitas.top[0], ['/', 25]);
    assert.deepEqual(e.embudo[0], ['Abrieron «Entrar gratis»', 8]);
    assert.equal(e.serie.length, 14);
    assert.deepEqual(e.serie.at(-1), { dia: '2026-12-24', paginas: 40, entradas: 12, registros: 2, confirmados: 1 });
    assert.equal(e.serie.at(-2).paginas, 7);
    assert.deepEqual(e.alertas, []);
  });

  it('ayer: el día anterior, con las alertas del informe', async () => {
    const e = (await get('?dia=ayer')).estadisticas;
    assert.equal(e.dia, '2026-12-23');
    assert.equal(e.visitas.paginas, 7);
    assert.equal(e.periodo.registros, 1);
    assert.ok(e.alertas.some((a) => a.includes('correos-cron')));
  });

  it('20 segundos de caché: no vuelve a leer Supabase en cada recarga', async () => {
    await get();
    await stats.add({ 'visitas:paginas': 5 }, NOW);
    assert.equal((await get('', ADMIN, NOW + 5_000)).estadisticas.visitas.paginas, 40);
    assert.equal((await get('', ADMIN, NOW + 25_000)).estadisticas.visitas.paginas, 45);
  });
});
