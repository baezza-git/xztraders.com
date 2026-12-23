/* ==========================================================================
   Cuenta de demostración (UID "PACOMASTER"): nivel máximo con datos de
   ejemplo, para enseñar la plataforma. No pregunta a LBANK, no sale en el
   torneo y no recibe los enlaces reales de las ventajas: quien escriba el UID
   no llega al Grupo Privado, al WhatsApp ni a ningún otro enlace privado.
   ========================================================================== */

import { DAY_MS, dayStart, monthStarts, summarize, weekStart } from './history.js';
import { TIERS } from './tiers.js';
import { retoWeek } from './reto.js';
import { CASHBACK, cashbackStats } from './cashback.js';
import { tradingAnalysis } from './analysis.js';

export const DEMO_UID = 'PACOMASTER';
const HISTORY_DAYS = 300;
const MONTH_TARGET = 105_000_000; // un poco más que el objetivo más alto del mes

export const isDemoUid = (raw) => String(raw ?? '').replace(/\s+/g, '').toUpperCase() === DEMO_UID;

// Ruido estable por día (siempre el mismo volumen para el mismo día).
const noise = (n) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

export function demoStats(now) {
  const today = dayStart(now);
  const since = today - HISTORY_DAYS * DAY_MS;
  const monthStart = monthStarts(now).current;
  const daysThisMonth = Math.round((today - monthStart) / DAY_MS) + 1;
  const days = {};
  for (let i = 0; i <= HISTORY_DAYS; i++) {
    const day = since + i * DAY_MS;
    const n = Math.round(day / DAY_MS);
    // Del mes en curso, lo justo para pasar el objetivo más alto; antes, 2–7 M al día, cada vez más.
    const base = day >= monthStart ? MONTH_TARGET / daysThisMonth : (2_500_000 + 4_500_000 * noise(n)) * (0.6 + i / HISTORY_DAYS);
    // Algún día sin operar y algún día de más, para que el análisis tenga de qué hablar.
    const r = noise(n + 3);
    days[day] = r < 0.12 && day < today ? 0 : Math.round(base * (0.92 + 0.16 * noise(n + 7)) * (r > 0.96 ? 3.6 : 1));
  }
  // El mes en curso, ajustado para que sume lo justo para el objetivo más alto.
  const monthKeys = Object.keys(days).filter((d) => Number(d) >= monthStart);
  const monthSum = monthKeys.reduce((s, d) => s + days[d], 0);
  for (const d of monthKeys) days[d] = Math.round((days[d] * MONTH_TARGET) / monthSum);
  const totals = summarize(days, now);
  const { estados, hechos } = retoWeek(days, weekStart(now), now);
  // Comisión de ejemplo: la de taker (0,06 %). Como en LBANK, el día en curso
  // no tiene dato y el de ayer sale al publicarse (hacia las 18:00 UTC, 2 h
  // después de cerrarse).
  const today0 = dayStart(now);
  const published = (d) => d < today0 - DAY_MS || (d === today0 - DAY_MS && now >= today0 + 2 * 3_600_000);
  const volumes = Object.fromEntries(Object.entries(days).filter(([d]) => published(Number(d))));
  // Un 35 % del volumen con órdenes límite (0,02 %), el resto taker (0,06 %).
  const fees = Object.fromEntries(Object.entries(volumes).map(([d, v]) => [d, v * (0.65 * CASHBACK.feeRate + 0.35 * 0.0002)]));
  return { since, deposit: { ok: true, amount: null }, deposited: true, ...totals, complete: true, tierId: TIERS[TIERS.length - 1].id, reto: { semana: weekStart(now), estados, hechos }, cashback: cashbackStats(volumes, fees, now), analysis: tradingAnalysis(volumes, fees, now) };
}
