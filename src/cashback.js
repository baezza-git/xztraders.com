/* ==========================================================================
   Cashback diario (solo socios de LBANK).

   LBANK devuelve al socio el CASHBACK.rate (10 %) de las comisiones de futuros
   que paga, y lo ingresa solo, cada día, a las 4:00 (hora de España). Lo
   configura el dueño de la web en su panel de afiliado de LBANK (de su 80 % de
   comisión de afiliado, 10 puntos van al socio). Aquí solo se calcula, para
   enseñárselo al socio, y siempre A LA BAJA (aproximado): con la comisión de
   cada día (`feeAmt` de /trade/user, sin descontar bonos ni cupones) por la
   parte que de verdad paga (`paidRatio`: payFee / fee de /future/tradeTotalNew,
   ver paidFeeRatio en src/member.js). La comisión cambia con el activo, el
   tipo de orden y el nivel VIP; por eso se usa la real de LBANK y no una fija.

   Cada día de LBANK (00:00–24:00 en UTC+8) se paga a las 4:00 de España del
   día siguiente: el primer «las 4:00» después de cerrarse (LBANK lo publica
   hacia las 18:00 UTC). Si un día no trae `feeAmt`, se estima con la comisión
   más baja (la de maker, 0,02 % del volumen) y se marca como estimado.
   ========================================================================== */

import { DAY_MS, LBANK_OFFSET_MS, dayStart, monthStarts } from './history.js';

export const CASHBACK = {
  rate: 0.1, // 10 % de la comisión
  feeRate: 0.0006, // comisión de taker de futuros de LBANK (calculadora)
  minFeeRate: 0.0002, // comisión de maker, la más baja: si falta el dato real de un día
  payHour: 4, // hora del pago, en España
  timeZone: 'Europe/Madrid',
  // Primer día de LBANK (UTC+8) con cashback: el día que se activó en LBANK.
  // CAMBIAR por la fecha real de activación antes de publicar.
  start: '2026-12-01',
};

// Días que van en la sesión (para el mes en curso y la lista de pagos).
export const CASHBACK_DAYS = 62;

const round4 = (n) => Math.round(n * 10_000) / 10_000;

// Inicio (en UTC+8) de un día de LBANK escrito como AAAA-MM-DD.
export function lbankDay(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return Date.UTC(y, m - 1, d) - LBANK_OFFSET_MS;
}

const madridHour = new Intl.DateTimeFormat('en-GB', { timeZone: CASHBACK.timeZone, hour: '2-digit', hourCycle: 'h23' });

// El instante en que son las `hour`:00 en España el día y/m/d (UTC+1 o UTC+2).
export function madridTime(y, m, d, hour) {
  for (const offset of [1, 2]) {
    const t = Date.UTC(y, m, d, hour) - offset * 3_600_000;
    if (Number(madridHour.format(t)) === hour) return t;
  }
  return Date.UTC(y, m, d, hour) - 3_600_000;
}

// Cuándo se paga el cashback del día de LBANK que empieza en `date`.
export function payTime(date) {
  const d = new Date(date + LBANK_OFFSET_MS); // fecha del día de LBANK
  return madridTime(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, CASHBACK.payHour);
}

// El próximo pago (las 4:00 de España) después de `now`.
export function nextPayTime(now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: CASHBACK.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).split('-').map(Number);
  const today = madridTime(parts[0], parts[1] - 1, parts[2], CASHBACK.payHour);
  return today > now ? today : madridTime(parts[0], parts[1] - 1, parts[2] + 1, CASHBACK.payHour);
}

/**
 * Lo que va en la sesión: { start, total, days: [[día, volumen, comisión, estimado]] }.
 * `volumes` y `fees`: { [día de LBANK]: USDT }. Solo cuenta desde CASHBACK.start.
 * `paidRatio` (0–1): la parte de la comisión que paga de verdad (sin bonos ni cupones).
 */
export function cashbackStats(volumes, fees, now, paidRatio = 1) {
  const ratio = Number.isFinite(paidRatio) ? Math.min(1, Math.max(0, paidRatio)) : 1;
  const start = lbankDay(CASHBACK.start);
  const from = Math.max(start, dayStart(now) - CASHBACK_DAYS * DAY_MS);
  let total = 0;
  const days = [];
  for (const [key, volume] of Object.entries(volumes)) {
    const date = Number(key);
    if (date < start || !(volume > 0)) continue;
    const real = Number(fees?.[key]);
    const fee = (real > 0 ? real : volume * CASHBACK.minFeeRate) * ratio;
    total += fee * CASHBACK.rate;
    if (date >= from) days.push([date, round4(volume), round4(fee), real > 0 ? 0 : 1]);
  }
  days.sort((a, b) => b[0] - a[0]);
  return { start, total: round4(total), days };
}

/**
 * Lo que ve el socio: último pago, próximo, este mes, total y los días, con
 * pagado o pendiente según la hora (`now`).
 */
export function buildCashback(stats, now) {
  const data = stats?.cashback;
  const monthStart = monthStarts(now).current;
  const days = (Array.isArray(data?.days) ? data.days : []).map(([date, volume, fee, estimated]) => {
    const paidAt = payTime(date);
    // La comisión no se manda al panel: solo el cashback y el volumen.
    return { date, volume, cashback: round4(fee * CASHBACK.rate), estimated: Boolean(estimated), paidAt, paid: now >= paidAt };
  });
  const sum = (list) => round4(list.reduce((s, d) => s + d.cashback, 0));
  const pending = days.filter((d) => !d.paid);
  return {
    rate: CASHBACK.rate,
    payHour: CASHBACK.payHour,
    start: data?.start ?? lbankDay(CASHBACK.start),
    last: days.find((d) => d.paid) || null,
    // Lo que ya está calculado y se paga en el próximo pago de las 4:00.
    pending: pending.length ? { cashback: sum(pending), paidAt: pending[pending.length - 1].paidAt } : null,
    nextPayAt: nextPayTime(now),
    month: sum(days.filter((d) => d.date >= monthStart)),
    total: round4(Number(data?.total) || 0),
    estimated: days.some((d) => d.estimated),
    days, // hasta 62 días (CASHBACK_DAYS): la web cuenta los de después de la aprobación
  };
}

// Cuánto devuelve una operación: margen × apalancamiento × 2 (abrir y cerrar) × comisión × 10 %.
export const cashbackFor = (volume, feeRate = CASHBACK.feeRate) => round4(volume * feeRate * CASHBACK.rate);
