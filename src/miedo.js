/* ==========================================================================
   Índice de miedo y codicia de las criptomonedas (/socios/miedo/,
   GET /api/mercado/miedo). El índice es el de alternative.me (0 = miedo
   extremo, 100 = codicia extrema), un valor al día desde febrero de 2018.

   Además del valor de hoy y su evolución, se cruza con el precio de BTC
   (src/data/btc-diario.js + Bitstamp en directo, como en src/ciclo.js) para
   ver qué hizo BTC 30 y 90 días después de cada zona.
   ========================================================================== */

import { BTC_DIARIO } from './data/btc-diario.js';
import { DAY, fetchRecentDays, mergeDaily } from './ciclo.js';

export const FNG_URL = 'https://api.alternative.me/fng/?limit=0&format=json';
const TIMEOUT_MS = 8000;

// Zonas (los mismos cortes que alternative.me).
export const ZONAS = [
  { id: 'miedo-extremo', nombre: 'Miedo extremo', max: 25 },
  { id: 'miedo', nombre: 'Miedo', max: 46 },
  { id: 'neutral', nombre: 'Neutral', max: 54 },
  { id: 'codicia', nombre: 'Codicia', max: 75 },
  { id: 'codicia-extrema', nombre: 'Codicia extrema', max: 100 },
];

export const zonaDe = (valor) => ZONAS.find((z) => valor <= z.max) || ZONAS.at(-1);

// [[inicio del día en segundos, valor 0–100]], de más antiguo a más nuevo.
export function parseFng(json) {
  if (!Array.isArray(json?.data)) throw new Error('alternative.me: respuesta sin datos');
  const map = new Map();
  for (const row of json.data) {
    const t = Number(row?.timestamp);
    const v = Number(row?.value);
    if (!Number.isFinite(t) || !Number.isInteger(v) || v < 0 || v > 100) continue;
    map.set(Math.floor(t / DAY) * DAY, v);
  }
  if (!map.size) throw new Error('alternative.me: sin valores');
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

const pct = (a, b) => Math.round((b / a - 1) * 1000) / 10;

function returnsAfter(days, closes, horizon) {
  const out = [];
  for (const t of days) {
    const a = closes.get(t);
    const b = closes.get(t + horizon * DAY);
    if (a && b) out.push(pct(a, b));
  }
  if (!out.length) return null;
  return {
    media: Math.round((out.reduce((s, v) => s + v, 0) / out.length) * 10) / 10,
    positivos: Math.round((out.filter((v) => v > 0).length / out.length) * 100),
    n: out.length,
  };
}

/**
 * `series`: [[t, valor]]; `btc`: [[t, máximo, mínimo, cierre]] diario;
 * `nextUpdate`: segundos que faltan para el próximo valor (o null).
 */
export function analyzeFng(series, btc, { now, nextUpdate = null }) {
  const byT = new Map(series);
  const last = series.at(-1);
  const at = (daysAgo) => {
    const t = last[0] - daysAgo * DAY;
    const v = byT.get(t);
    return v === undefined ? null : { t, valor: v, zona: zonaDe(v).id };
  };
  const year = series.filter(([t]) => t > last[0] - 365 * DAY);
  const max = year.reduce((m, r) => (r[1] > m[1] ? r : m), year[0]);
  const min = year.reduce((m, r) => (r[1] < m[1] ? r : m), year[0]);
  const diasZona = Object.fromEntries(ZONAS.map((z) => [z.id, 0]));
  for (const [, v] of year) diasZona[zonaDe(v).id]++;

  // Qué hizo BTC después de cada zona (todo el histórico del índice).
  const closes = new Map(btc.map((r) => [r[0], r[3]]));
  const despues = ZONAS.map((z) => {
    const days = series.filter(([, v]) => zonaDe(v).id === z.id).map(([t]) => t);
    return { zona: z.id, nombre: z.nombre, dias: days.length, d30: returnsAfter(days, closes, 30), d90: returnsAfter(days, closes, 90) };
  });

  const first = series[0][0];
  return {
    actual: { t: last[0], valor: last[1], zona: zonaDe(last[1]).id, nombre: zonaDe(last[1]).nombre },
    ayer: at(1),
    semana: at(7),
    mes: at(30),
    anio: {
      max: { t: max[0], valor: max[1], zona: zonaDe(max[1]).id },
      min: { t: min[0], valor: min[1], zona: zonaDe(min[1]).id },
      media: Math.round(year.reduce((s, r) => s + r[1], 0) / year.length),
      diasZona,
    },
    despues,
    zonas: ZONAS,
    proximaActualizacion: Number.isFinite(nextUpdate) ? nextUpdate : null,
    serie: series,
    btc: btc.filter((r) => r[0] >= first).map((r) => [r[0], r[3]]),
    actualizado: now,
  };
}

export async function fetchFng(fetchImpl = fetch) {
  const res = await fetchImpl(FNG_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`alternative.me: HTTP ${res.status}`);
  const json = await res.json();
  const next = Number(json?.data?.[0]?.time_until_update);
  return { series: parseFng(json), nextUpdate: Number.isFinite(next) ? next : null };
}

// Índice (obligatorio) + precio de BTC (el guardado y, si se puede, los días nuevos).
export async function loadFng(fetchImpl = fetch, now = Date.now()) {
  const { series, nextUpdate } = await fetchFng(fetchImpl);
  let extra = [];
  try {
    extra = await fetchRecentDays(BTC_DIARIO.at(-1)[0] + DAY, fetchImpl, now);
  } catch (err) {
    console.error(`Miedo y codicia: ${err.message}`);
  }
  return analyzeFng(series, mergeDaily(BTC_DIARIO, extra), { now: Math.floor(now / 1000), nextUpdate });
}
