import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CASHBACK, buildCashback, cashbackFor, cashbackStats, lbankDay, nextPayTime, payTime } from '../src/cashback.js';
import { syncHistory } from '../src/history.js';
import { buildProfile } from '../src/tiers.js';

const iso = (t) => new Date(t).toISOString();

describe('cashback', () => {
  it('es el 10 % de la comisión: 0,62 USDT por una operación de 100 USDT a 52x', () => {
    assert.equal(CASHBACK.rate, 0.1);
    assert.equal(cashbackFor(10_400), 0.624);
    assert.equal(cashbackFor(1_000_000), 60);
  });

  it('cada día de LBANK se paga al día siguiente a las 10:02 de China: 3:02 en España en invierno, 4:02 en verano', () => {
    assert.equal(iso(payTime(lbankDay('2026-12-22'))), '2026-12-23T02:02:00.000Z'); // 3:02 en España (CET)
    assert.equal(iso(payTime(lbankDay('2026-07-10'))), '2026-07-11T02:02:00.000Z'); // 4:02 en España (CEST)
    assert.equal(iso(payTime(lbankDay('2026-12-31'))), '2027-01-01T02:02:00.000Z'); // cambio de año
    assert.equal(iso(payTime(lbankDay('2028-02-28'))), '2028-02-29T02:02:00.000Z'); // bisiesto
    // Cambios de hora en España (29 de marzo y 25 de octubre de 2026): China no cambia.
    assert.equal(iso(payTime(lbankDay('2026-03-28'))), '2026-03-29T02:02:00.000Z');
    assert.equal(iso(payTime(lbankDay('2026-10-24'))), '2026-10-25T02:02:00.000Z');
    // Lo de la captura del socio: lo operado el 18-12 (día de LBANK) llega el 19-12 a las 03:02 de España.
    const madrid = (t) => new Date(t).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
    assert.equal(madrid(payTime(lbankDay('2026-12-18'))), '19/12, 03:02');
    assert.equal(madrid(payTime(lbankDay('2026-07-10'))), '11/7, 04:02');
    // Siempre después de que cierre el día de LBANK (00:00 de China = 16:00 UTC).
    for (const day of ['2026-01-01', '2026-03-28', '2026-06-30', '2026-10-24', '2026-12-22']) {
      const t = payTime(lbankDay(day));
      assert.equal(t - lbankDay(day), 34 * 3_600_000 + 2 * 60_000, day);
    }
    assert.equal(iso(nextPayTime(Date.parse('2026-12-23T02:01:59Z'))), '2026-12-23T02:02:00.000Z');
    assert.equal(iso(nextPayTime(Date.parse('2026-12-23T02:02:00Z'))), '2026-12-24T02:02:00.000Z');
    assert.equal(iso(nextPayTime(Date.parse('2026-12-23T23:59:00Z'))), '2026-12-24T02:02:00.000Z');
    assert.equal(iso(nextPayTime(Date.parse('2026-07-10T01:00:00Z'))), '2026-07-10T02:02:00.000Z');
  });

  it('usa la comisión real de LBANK; si falta, la estima a la baja (0,02 %, maker) y lo marca', () => {
    const now = Date.parse('2026-12-23T13:00:00Z');
    const d21 = lbankDay('2026-12-21');
    const d22 = lbankDay('2026-12-22');
    const old = lbankDay('2026-11-20'); // antes de CASHBACK.start: no cuenta
    const stats = cashbackStats({ [d21]: 1_000_000, [d22]: 500_000, [old]: 9e6 }, { [d21]: 450 }, now);
    assert.equal(stats.total, 45 + 10);
    assert.deepEqual(stats.days, [[d22, 500_000, 100, 1], [d21, 1_000_000, 450, 0]]);
  });

  it('solo sobre lo que paga de verdad: descuenta bonos y cupones (paidRatio)', () => {
    const now = Date.parse('2026-12-23T13:00:00Z');
    const d21 = lbankDay('2026-12-21');
    // Pagó 450 de comisión, pero un 40 % fue con bono: el cashback va sobre 270.
    const stats = cashbackStats({ [d21]: 1_000_000 }, { [d21]: 450 }, now, 0.6);
    assert.equal(stats.total, 27);
    assert.deepEqual(stats.days, [[d21, 1_000_000, 270, 0]]);
    // Valores raros: nunca más del 100 % ni menos de 0.
    assert.equal(cashbackStats({ [d21]: 1_000_000 }, { [d21]: 450 }, now, 3).total, 45);
    assert.equal(cashbackStats({ [d21]: 1_000_000 }, { [d21]: 450 }, now, -1).total, 0);
  });

  it('pagado o pendiente según la hora: el de ayer se paga hoy a las 3:02 (invierno)', () => {
    const d21 = lbankDay('2026-12-21');
    const d22 = lbankDay('2026-12-22');
    const stats = { cashback: { start: lbankDay(CASHBACK.start), total: 75, days: [[d22, 500_000, 300, 0], [d21, 1_000_000, 450, 0]] } };
    // 22 de diciembre a las 20:00 UTC: el 21 ya está pagado (22, 3:02); el 22 se paga el 23 a las 3:02.
    const before = buildCashback(stats, Date.parse('2026-12-22T20:00:00Z'));
    assert.equal(before.last.date, d21);
    assert.equal(before.last.cashback, 45);
    assert.deepEqual(before.pending, { cashback: 30, paidAt: Date.parse('2026-12-23T02:02:00Z') });
    // Un minuto antes del pago, aún pendiente.
    assert.notEqual(buildCashback(stats, Date.parse('2026-12-23T02:01:00Z')).pending, null);
    assert.equal(before.month, 75);
    // Desde las 3:02 del 23: los dos pagados.
    const after = buildCashback(stats, Date.parse('2026-12-23T02:02:00Z'));
    assert.equal(after.last.date, d22);
    assert.equal(after.pending, null);
    assert.equal(after.days.every((d) => d.paid), true);
  });

  it('el historial guarda la comisión de cada día (feeAmt)', async () => {
    const now = Date.parse('2026-12-23T13:00:00Z');
    const d22 = lbankDay('2026-12-22');
    const res = await syncHistory({ uid: 'LBA1', since: now - 10 * 86_400_000, now, fetchDays: async () => [{ statsDate: d22, tradeAmt: 100_000, feeAmt: 60 }] });
    assert.deepEqual(res.fees, { [d22]: 60 });
  });

  it('socio de BingX: sin cashback (lo paga LBANK)', () => {
    const p = buildProfile({ uid: '123', stats: { exchange: 'bingx', lifetime: 1e6 } }, {});
    assert.deepEqual(p.cashback, { lbankOnly: true });
    const l = buildProfile({ uid: 'LBA1', stats: { lifetime: 1e6 } }, {});
    assert.equal(l.cashback.rate, 0.1);
    assert.equal(l.cashback.total, 0);
  });
});
