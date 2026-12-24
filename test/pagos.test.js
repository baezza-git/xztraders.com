import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { KEYS, readAdmin, runJob, weeklyPayouts } from '../src/torneo/job.js';

const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8; // inicio del día de LBANK (UTC+8)

function memoryStore() {
  const map = new Map([[KEYS.index, []]]);
  return { map, get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : null), set: async (k, v) => map.set(k, structuredClone(v)) };
}

function fakeLBank(team, vols) {
  return async (url) => {
    const u = new URL(url);
    const p = Object.fromEntries(u.searchParams);
    const data = u.pathname.endsWith('/team/list')
      ? Number(p.start) === 0 ? team : []
      : Object.entries(vols[p.openId] || {}).filter(([d]) => +d >= +p.startTime && +d <= +p.endTime).map(([d, v]) => ({ statsDate: +d, tradeAmt: String(v) }));
    return Response.json({ result: 'true', error_code: 0, data });
  };
}

const team = ['LBA0000001', 'LBA0000002', 'LBA0000003'].map((openId) => ({ openId, directInvitation: true, transaction: true }));
const vols = {
  LBA0000001: { [day(2026, 11, 10)]: 12e6, [day(2026, 11, 20)]: 8e6 }, // 20M → 15M: 300 USDT
  LBA0000002: { [day(2026, 11, 15)]: 3e6 }, // 3M: sin premio
  LBA0000003: { [day(2026, 11, 5)]: 40e6, [day(2026, 11, 30)]: 20e6 }, // 60M → 50M: 1.500 USDT
};
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' };

describe('pagos de cada semana', () => {
  it('al terminar el mes calcula el premio por operar de todos los socios', async () => {
    const store = memoryStore();
    const r = await runJob({ env: ENV, store, fetchImpl: fakeLBank(team, vols), now: Date.UTC(2026, 11, 1, 20), action: 'update', sleep: async () => {} });
    assert.equal(r.ok, true, r.log?.join(' '));
    const month = await store.get(KEYS.month('2026-11'));
    assert.deepEqual(month.ganadores.map((g) => [g.uid, g.objetivo, g.premio]), [['LBA0000003', '50M', 1500], ['LBA0000001', '15M', 300]]);
  });

  it('si LBANK aún no tiene el último día del mes, espera', async () => {
    const store = memoryStore();
    const sinUltimo = { LBA0000001: vols.LBA0000001 };
    await runJob({ env: ENV, store, fetchImpl: fakeLBank(team, sinUltimo), now: Date.UTC(2026, 11, 1, 20), action: 'update', sleep: async () => {} });
    assert.equal(await store.get(KEYS.month('2026-11')), null);
  });

  it('la lista del lunes junta torneo, reto y el mes que terminó esa semana, y se puede marcar pagado', async () => {
    const store = memoryStore();
    await runJob({ env: ENV, store, fetchImpl: fakeLBank(team, vols), now: Date.UTC(2026, 11, 1, 20), action: 'update', sleep: async () => {} });
    await store.set(KEYS.full('2026-S49'), [
      { puesto: 1, uid: 'LBA0000003', uidOculto: 'LBA***0003', volumen: 9e5, premio: 180 },
      { puesto: 2, uid: 'LBA0000001', uidOculto: 'LBA***0001', volumen: 5e4, premio: 0 }, // sin el mínimo: no cobra
    ]);
    const semanas = [{ id: '2026-S49', estado: 'finalizada', inicio: '2026-11-30', fin: '2026-12-06' }];
    await store.set(KEYS.reto('2026-S49'), { semana: '2026-S49', completaron: 1, ganadores: [{ uid: 'LBA0000002', volumen: 2e5 }] });
    const [w] = await weeklyPayouts(store, semanas);
    assert.equal(w.lunes, '2026-12-07');
    assert.deepEqual(w.items.map((i) => [i.tipo, i.uid, i.importe]), [
      ['torneo', 'LBA0000003', 180],
      ['reto', 'LBA0000002', 10],
      ['mes', 'LBA0000003', 1500],
      ['mes', 'LBA0000001', 300],
    ]);
    assert.equal(w.total, 1990);

    // Marcar pagado desde /admin/ (POST con la clave).
    resetState();
    const ADMIN = { SESSION_SECRET: 'x'.repeat(40) };
    const post = (body, key = createSession({ adm: 1, acc: 'acc-1' }, `${ADMIN.SESSION_SECRET}:admin`, Date.now())) =>
      handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/torneo', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), ADMIN, { tournamentStore: store, ip: '1.2.3.4' });
    assert.equal((await post({ action: 'paid', clave: 'torneo:2026-S49:LBA0000003', pagado: true })).status, 200);
    assert.equal((await post({ action: 'paid', clave: 'nada<script>', pagado: true })).status, 400);
    assert.equal((await post({ action: 'paid', clave: 'torneo:2026-S49:LBA0000003', pagado: true }, 'mala')).status, 401);
    const again = (await weeklyPayouts(store, semanas))[0];
    assert.equal(again.items[0].pagado, true);
    assert.equal(again.pendiente, 1810);
    const admin = await readAdmin(store);
    assert.ok(Array.isArray(admin.pagos));
    assert.ok(admin.pagados.includes('torneo:2026-S49:LBA0000003'));
    assert.deepEqual(admin.meses.find((m) => m.mes === '2026-11').ganadores.map((g) => g.uid), ['LBA0000003', 'LBA0000001']);
  });
});
