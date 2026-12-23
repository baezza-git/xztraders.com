/* ==========================================================================
   Historial de volumen de un socio (futuros), día a día, desde su registro.

   LBANK solo deja pedir 90 días por consulta y 5 consultas cada 10 s, así
   que el historial se guarda en Netlify Blobs (caché, se puede rehacer):
   la primera vez se descarga por tramos y luego solo los últimos días.
   Los días van en hora de China (UTC+8), como los cuenta LBANK.
   ========================================================================== */

export const DAY_MS = 86_400_000;
export const LBANK_OFFSET_MS = 8 * 3_600_000;

// Tramo máximo que acepta /trade/user (probado: 90 días sí, 120 no).
export const WINDOW_DAYS = 90;
// Tramos como máximo por petición; si falta historial, sigue en la próxima.
export const MAX_WINDOWS = 3;

// Inicio del día de LBANK (00:00 en UTC+8) que contiene `ts`.
export function dayStart(ts) {
  return Math.floor((ts + LBANK_OFFSET_MS) / DAY_MS) * DAY_MS - LBANK_OFFSET_MS;
}

// Inicio del mes en curso y del anterior según el calendario de LBANK.
export function monthStarts(now) {
  const d = new Date(now + LBANK_OFFSET_MS);
  return {
    current: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - LBANK_OFFSET_MS,
    previous: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1) - LBANK_OFFSET_MS,
  };
}

/**
 * Pone al día el historial y lo devuelve: { days: { [statsDate]: volumen },
 * fees: { [statsDate]: comisión }, complete }. La comisión (feeAmt) es para el
 * cashback (src/cashback.js).
 * `fetchDays(startTime, endTime)` llama a LBANK y devuelve sus registros diarios.
 * `store` (opcional) tiene get(key) y set(key, value) con JSON.
 */
export async function syncHistory({ uid, since, now, fetchDays, store = null, tradeKey = '1', maxWindows = MAX_WINDOWS }) {
  const key = `v1/${tradeKey}/${uid}`;
  const saved = store ? await store.get(key) : null;
  const days = { ...(saved?.days || {}) };
  const fees = { ...(saved?.fees || {}) };

  // Se vuelve a pedir desde ayer: el día en curso cambia y el anterior puede
  // tardar en cerrarse en LBANK.
  const resyncFrom = dayStart(now) - DAY_MS;
  let from = Math.max(dayStart(since), saved?.syncedUntil ?? 0);
  if (saved?.syncedUntil) from = Math.min(from, resyncFrom);
  // Historial de antes del cashback (sin comisiones): vuelve a pedir los
  // últimos 60 días para tenerlas; lo anterior se estima.
  if (saved?.syncedUntil && !saved.fees) from = Math.min(from, Math.max(dayStart(since), resyncFrom - 60 * DAY_MS));

  let windows = 0;
  while (from <= now && windows < maxWindows) {
    const to = Math.min(from + WINDOW_DAYS * DAY_MS - 1, now);
    for (const day of await fetchDays(from, to)) {
      const date = Number(day?.statsDate);
      const amount = Number(day?.tradeAmt) || 0;
      const fee = Number(day?.feeAmt) || 0;
      if (!Number.isFinite(date)) continue;
      if (amount > 0) days[date] = amount;
      else delete days[date];
      if (amount > 0 && fee > 0) fees[date] = fee;
      else delete fees[date];
    }
    windows += 1;
    from = to + 1;
  }

  const complete = from > now;
  const syncedUntil = complete ? resyncFrom : from;
  if (store) await store.set(key, { days, fees, syncedUntil });
  return { days, fees, complete };
}

// Inicio de la semana en curso (lunes 00:00 en UTC+8), como el torneo semanal.
export function weekStart(now) {
  const today = dayStart(now);
  const weekday = new Date(today + LBANK_OFFSET_MS).getUTCDay(); // 0 = domingo
  return today - ((weekday + 6) % 7) * DAY_MS;
}

// Totales a partir del historial: semana, mes en curso (con cada día), mes anterior y total.
export function summarize(days, now) {
  const starts = monthStarts(now);
  const week = weekStart(now);
  let weekTotal = 0;
  const daysInMonth = Math.round((monthStarts(starts.current + 40 * DAY_MS).current - starts.current) / DAY_MS);
  const monthDays = new Array(daysInMonth).fill(0);
  let month = 0;
  let previousMonth = 0;
  let lifetime = 0;
  let lastTrade = null; // día de la última operación (para los emails de src/correos.js)
  for (const [date, amount] of Object.entries(days)) {
    const ts = Number(date);
    lifetime += amount;
    if (amount > 0 && (lastTrade === null || ts > lastTrade)) lastTrade = ts;
    if (ts >= week) weekTotal += amount;
    if (ts >= starts.current) {
      month += amount;
      const i = Math.floor((ts - starts.current) / DAY_MS);
      if (i >= 0 && i < daysInMonth) monthDays[i] += amount;
    } else if (ts >= starts.previous) {
      previousMonth += amount;
    }
  }
  const round = (n) => Math.round(n * 100) / 100;
  return {
    month: round(month),
    previousMonth: round(previousMonth),
    lifetime: round(lifetime),
    week: round(weekTotal),
    weekStart: week,
    monthDays: monthDays.map(round),
    monthStart: starts.current,
    lastTrade,
  };
}
