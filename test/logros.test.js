import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { LOGROS, achievementContext, evaluateAchievements } from '../src/logros.js';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

const H8 = 8 * 3_600_000;
const DAY = 86_400_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8; // inicio del día de LBANK (UTC+8)

describe('logros', () => {
  it('rachas, mejor mes y días operados en un mes, con el historial diario', () => {
    const days = {};
    // Noviembre: del 1 al 8 seguidos (8 días) con 200K cada uno; 20 y 21 sueltos.
    for (let d = 1; d <= 8; d++) days[day(2026, 11, d)] = 200_000;
    days[day(2026, 11, 20)] = 50_000;
    days[day(2026, 11, 21)] = 50_000;
    // Diciembre: 3 días
    days[day(2026, 12, 1)] = 10_000;
    days[day(2026, 12, 2)] = 10_000;
    days[day(2026, 12, 4)] = 10_000;
    const ctx = achievementContext({ days, stats: { since: day(2026, 10, 1) }, now: day(2026, 12, 5) });
    assert.equal(ctx.bestStreak, 8);
    assert.equal(ctx.bestMonth, 1_700_000);
    assert.equal(ctx.bestMonthDays, 10);
    assert.equal(ctx.lifetime, 1_730_000);
  });

  it('se consiguen al llegar a la meta y no se pierden', () => {
    const ctx = achievementContext({ days: {}, stats: { lifetime: 1_200_000, since: Date.UTC(2026, 10, 1) }, tournamentBest: 3, rankingPos: 14 });
    const { logros, nuevos } = evaluateAchievements(ctx);
    const got = logros.filter((l) => l.conseguido).map((l) => l.id);
    assert.deepEqual(got, ['primer-trade', 'vol-100k', 'vol-1m', 'top10-torneo', 'podio-torneo', 'fundador']);
    assert.deepEqual(nuevos, got);
    // Guardados: aunque ahora no cumpla, siguen conseguidos y no son nuevos
    const saved = Object.fromEntries(got.map((id) => [id, { at: 1, serie: 1 }]));
    const again = evaluateAchievements(achievementContext({ days: {}, stats: { lifetime: 0 } }), saved);
    assert.equal(again.nuevos.length, 0);
    assert.ok(again.logros.find((l) => l.id === 'vol-1m').conseguido);
    assert.equal(LOGROS.length, new Set(LOGROS.map((l) => l.id)).size);
  });
});

describe('/api/logros', () => {
  beforeEach(() => resetState());
  const ENV = { SESSION_SECRET: 'x'.repeat(40) };
  const NOW = Date.UTC(2026, 11, 7, 12);
  function memoryStore() {
    const map = new Map();
    return { map, get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : null), set: async (k, v) => map.set(k, structuredClone(v)) };
  }
  const call = (uid, stats, store, achievementStore) => {
    const token = stats && createSession({ uid, at: NOW, stats }, ENV.SESSION_SECRET, NOW);
    return handleApi(new Request('https://xztraders-socios.netlify.app/api/logros', { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now: NOW, store, achievementStore }).then((r) => r.json());
  };

  it('pide sesión y depósito', async () => {
    assert.deepEqual(await call('LBA1', null, memoryStore()), { ok: false, code: 'no_session' });
    assert.deepEqual(await call('LBA1', { deposit: { ok: false, amount: 0 } }, memoryStore()), { ok: false, code: 'no_deposit' });
  });

  it('mintea los nuevos con su número de serie y cuenta cuántos socios los tienen', async () => {
    const store = memoryStore();
    store.map.set('v1/1/LBA1', { days: { [day(2026, 12, 1)]: 60_000, [day(2026, 12, 2)]: 60_000, [day(2026, 12, 3)]: 60_000 } });
    const stats = { deposit: { ok: true }, since: day(2026, 11, 1) };
    const a = await call('LBA1', stats, store);
    assert.equal(a.ok, true);
    assert.deepEqual(a.nuevos, ['primer-trade', 'vol-100k', 'racha-3', 'fundador']);
    assert.equal(a.logros.find((l) => l.id === 'vol-100k').serie, 1);
    assert.equal(a.conseguidos, 4);
    // Otra visita: ya no son nuevos y conservan su serie
    const again = await call('LBA1', stats, store);
    assert.deepEqual(again.nuevos, []);
    assert.equal(again.logros.find((l) => l.id === 'racha-3').serie, 1);
    // Otro socio: serie 2 y ya lo tienen 2
    store.map.set('v1/1/LBA2', { days: { [day(2026, 12, 1)]: 150_000 } });
    const b = await call('LBA2', stats, store);
    const club = b.logros.find((l) => l.id === 'vol-100k');
    assert.equal(club.serie, 2);
    assert.equal(club.socios, 2);
    assert.equal(b.logros.find((l) => l.id === 'racha-3').conseguido, false);
  });

  it('con almacén propio: lo guardado antes en el del volumen se copia y no se vuelve a mintear', async () => {
    const volume = memoryStore();
    const own = memoryStore();
    volume.map.set('v1/1/LBA1', { days: { [day(2026, 12, 1)]: 150_000 } });
    volume.map.set('v1/logros/LBA1', { 'primer-trade': { at: 1, serie: 7 }, 'vol-100k': { at: 1, serie: 3 } });
    volume.map.set('v1/logros/_conteo', { 'primer-trade': 9, 'vol-100k': 4 });
    const stats = { deposit: { ok: true }, since: day(2026, 11, 1) };
    const a = await call('LBA1', stats, volume, own);
    assert.deepEqual(a.nuevos, ['fundador']);
    assert.equal(a.logros.find((l) => l.id === 'vol-100k').serie, 3);
    assert.equal(own.map.get('v1/logros/LBA1')['primer-trade'].serie, 7);
    assert.equal(own.map.get('v1/logros/_conteo')['vol-100k'], 4);
    const again = await call('LBA1', stats, volume, own);
    assert.deepEqual(again.nuevos, []);
  });
});
