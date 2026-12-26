/* ==========================================================================
   Cashback diario (solo socios de LBANK).

   LBANK devuelve al socio el CASHBACK.rate (10 %) de las comisiones de futuros
   que paga, y lo ingresa solo, cada día, a las 10:02 de China (UTC+8): las
   3:02 de España en invierno y las 4:02 en verano (captura de un socio:
   «Futures Commission Incoming» entre 03:01:57 y 03:02:14 en diciembre). Lo
   configura el dueño de la web en su panel de afiliado de LBANK (de su 80 % de
   comisión de afiliado, 10 puntos van al socio). Aquí solo se calcula, para
   enseñárselo al socio, y siempre A LA BAJA (aproximado): con la comisión de
   cada día (`feeAmt` de /trade/user, sin descontar bonos ni cupones) por la
   parte que de verdad paga (`paidRatio`: payFee / fee de /future/tradeTotalNew,
   ver paidFeeRatio en src/member.js). La comisión cambia con el activo, el
   tipo de orden y el nivel VIP; por eso se usa la real de LBANK y no una fija.

   Cada día de LBANK (00:00–24:00 en UTC+8) se paga al día siguiente a las
   10:02 de China (02:02 UTC, todo el año: China no cambia de hora). Si un día no trae `feeAmt`, se estima con la comisión
   más baja (la de maker, 0,02 % del volumen) y se marca como estimado.
   ========================================================================== */

import { DAY_MS, LBANK_OFFSET_MS, dayStart, monthStarts } from './history.js';

export const CASHBACK = {
  rate: 0.1, // 10 % de la comisión
  feeRate: 0.0006, // comisión de taker de futuros de LBANK (calculadora)
  minFeeRate: 0.0002, // comisión de maker, la más baja: si falta el dato real de un día
  // Hora del pago: 10:02 de China del día siguiente = 02:02 UTC (3:02 en
  // España en invierno, 4:02 en verano).
  payUtc: { hour: 2, minute: 2 },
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

const PAY_UTC_MS = (CASHBACK.payUtc.hour * 60 + CASHBACK.payUtc.minute) * 60_000;

// Cuándo se paga el cashback del día de LBANK que empieza en `date`: el día
// siguiente (en UTC el día de LBANK termina a las 16:00) a las 02:02 UTC.
export function payTime(date) {
  const d = new Date(date + LBANK_OFFSET_MS); // fecha del día de LBANK
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) + PAY_UTC_MS;
}

// El próximo pago (las 02:02 UTC) después de `now`.
export function nextPayTime(now) {
  const today = Math.floor(now / DAY_MS) * DAY_MS + PAY_UTC_MS;
  return today > now ? today : today + DAY_MS;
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
    payUtc: CASHBACK.payUtc,
    start: data?.start ?? lbankDay(CASHBACK.start),
    last: days.find((d) => d.paid) || null,
    // Lo que ya está calculado y se paga en el próximo pago (02:02 UTC).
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
