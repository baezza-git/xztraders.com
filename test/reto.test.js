import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RETO, retoWeek, retoWinners } from '../src/reto.js';
import { buildProfile } from '../src/tiers.js';
import { KEYS, readAdmin, readTournament, runJob, weeklyPayouts } from '../src/torneo/job.js';

const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8; // inicio del día de LBANK (UTC+8)
const MON = day(2026, 11, 16); // lunes de la semana 47
const week = (vals) => Object.fromEntries(vals.map((v, i) => [MON + i * 86_400_000, v]));

describe('reto semanal «7 días operando»', () => {
  it('bases: cada semana, 10 USDT a los 20 con más volumen que operen los 7 días con 20.000 USDT', () => {
    assert.deepEqual({ ...RETO }, { id: '7-dias', desde: '2026-S47', dias: 7, minimo: 20_000, premio: 10, plazas: 20 });
  });

  it('día a día: hecho, fallado (día pasado sin el mínimo) o aún no (hoy y futuros)', () => {
    const days = week([25_000, 19_999, 30_000, 0, 0, 0, 0]);
    const wed = Date.UTC(2026, 10, 18, 2); // miércoles en UTC+8
    assert.deepEqual(retoWeek(days, MON, wed).estados, [1, -1, 1, 0, 0, 0, 0]);
    assert.equal(retoWeek(days, MON, wed).fallado, true);
    const ok = week([20_000, 20_000, 0, 0, 0, 0, 0]);
    const r = retoWeek(ok, MON, wed); // el miércoles sin volumen todavía no falla: es hoy
    assert.deepEqual(r.estados, [1, 1, 0, 0, 0, 0, 0]);
    assert.equal(r.fallado, false);
    assert.equal(retoWeek(week(Array(7).fill(21_000)), MON, MON + 7 * 86_400_000).completo, true);
  });

  it('ganadores: solo quien hizo los 7 días, y como mucho 20, los de más volumen', () => {
    const traders = Array.from({ length: 25 }, (_, i) => ({ uid: `LBA00000${String(i).padStart(2, '0')}`, days: week(Array(7).fill(20_000 + i * 1000)) }));
    traders.push({ uid: 'LBA0FALLA1', days: week([9e6, 9e6, 9e6, 9e6, 9e6, 9e6, 10_000]) }); // mucho volumen pero el domingo no llega
    const r = retoWinners(traders, MON);
    assert.equal(r.completaron, 25);
    assert.equal(r.ganadores.length, 20);
    assert.equal(r.ganadores[0].uid, 'LBA0000024');
    assert.ok(!r.ganadores.some((g) => g.uid === 'LBA0FALLA1'));
  });

  it('el perfil lleva cómo va el socio esta semana', () => {
    const p = buildProfile({ uid: 'LBA1', stats: { reto: { semana: MON, estados: [1, 1, 0, 0, 0, 0, 0], hechos: 2 } } }, {});
    assert.equal(p.reto.hechos, 2);
    assert.deepEqual(p.reto.estados, [1, 1, 0, 0, 0, 0, 0]);
    assert.equal(p.reto.plazas, 20);
  });

  it('el cierre del lunes calcula los ganadores de la semana; la web los ve con UID ocultos y admin completos', async () => {
    const map = new Map([[KEYS.index, []]]);
    const store = { get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : null), set: async (k, v) => map.set(k, structuredClone(v)) };
    const team = ['LBA0000001', 'LBA0000002', 'LBA0000003'].map((openId) => ({ openId, directInvitation: true, transaction: true }));
    const vols = {
      LBA0000001: week(Array(7).fill(30_000)), // completo
      LBA0000002: week(Array(7).fill(50_000)), // completo, más volumen
      LBA0000003: week([9e5, 9e5, 9e5, 9e5, 9e5, 9e5, 0]), // falla el domingo
    };
    const fake = async (url) => {
      const u = new URL(url);
      const p = Object.fromEntries(u.searchParams);
      const data = u.pathname.endsWith('/team/list')
        ? Number(p.start) === 0 ? team : []
        : Object.entries(vols[p.openId] || {}).filter(([d]) => +d >= +p.startTime && +d <= +p.endTime).map(([d, v]) => ({ statsDate: +d, tradeAmt: String(v) }));
      return Response.json({ result: 'true', error_code: 0, data });
    };
    // Lunes 23 de noviembre, 09:07 en Madrid: cierre de la semana 47.
    const r = await runJob({ env: { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' }, store, fetchImpl: fake, now: Date.UTC(2026, 10, 23, 8, 7), sleep: async () => {} });
    assert.equal(r.ok, true, r.log?.join(' '));
    assert.equal((await store.get(KEYS.week('2026-S47'))).estado, 'finalizada');
    const admin = (await readAdmin(store)).reto.semanas['2026-S47'];
    assert.deepEqual(admin.ganadores.map((g) => g.uid), ['LBA0000002', 'LBA0000001']);
    assert.equal(admin.completaron, 2);
    const pub = (await readTournament(store)).reto.semanas['2026-S47'];
    assert.deepEqual(pub.ganadores.map((g) => g.uid), ['LBA***0002', 'LBA***0001']);
    assert.ok(!JSON.stringify((await readTournament(store)).reto).includes('LBA0000002'));
    // En los pagos del lunes, con el torneo.
    const [pagos] = await weeklyPayouts(store, (await readTournament(store)).semanas);
    assert.equal(pagos.semana, '2026-S47');
    assert.deepEqual(pagos.items.filter((i) => i.tipo === 'reto').map((i) => [i.uid, i.importe]), [['LBA0000002', 10], ['LBA0000001', 10]]);
  });
});
