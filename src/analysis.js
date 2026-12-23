/* ==========================================================================
   Análisis del trading del socio, con lo que LBANK nos da de cada día:
   volumen (tradeAmt) y comisión (feeAmt) de futuros. No hay operaciones
   sueltas ni beneficios: el win rate y el PnL no salen de aquí.

   Todo en días de LBANK (UTC+8), de los últimos 30 (ventana) y 90 (rachas y
   día de la semana). Va dentro del token de sesión: pocos números.
   - d30, vol30, avg: días operados, volumen y media por día operado.
   - best: [día, volumen] del mejor día de los 30.
   - streak / maxStreak: días seguidos operando (hasta hoy o ayer) y la mejor
     racha de los 90.
   - wk: [volumen de los últimos 7 días, de los 7 anteriores].
   - dow: reparto del volumen de los 90 días por día de la semana (lunes
     primero), en % enteros.
   - limit: % del volumen hecho con órdenes límite (maker), estimado con la
     comisión media: 0,06 % todo taker, 0,02 % todo maker. null sin datos.
   - spikes: días de los 30 con más del triple del volumen normal (mediana).
   ========================================================================== */

import { DAY_MS, LBANK_OFFSET_MS, dayStart } from './history.js';

const TAKER = 0.0006;
const MAKER = 0.0002;

export function tradingAnalysis(days, fees = {}, now = Date.now()) {
  const today = dayStart(now);
  const vol = (d) => Number(days[d]) || 0;
  const from30 = today - 29 * DAY_MS;
  const from90 = today - 89 * DAY_MS;

  let d30 = 0, vol30 = 0, best = null, feeSum = 0, feeVol = 0;
  const active = [];
  for (let d = from30; d <= today; d += DAY_MS) {
    const v = vol(d);
    if (v <= 0) continue;
    d30++; vol30 += v; active.push(v);
    if (!best || v > best[1]) best = [d, Math.round(v)];
    const f = Number(fees[d]);
    if (f > 0) { feeSum += f; feeVol += v; }
  }

  // Rachas: la de ahora cuenta aunque hoy aún no haya dato.
  let streak = 0;
  for (let d = vol(today) > 0 ? today : today - DAY_MS; vol(d) > 0; d -= DAY_MS) streak++;
  let maxStreak = 0, run = 0;
  const dow = [0, 0, 0, 0, 0, 0, 0];
  let vol90 = 0;
  for (let d = from90; d <= today; d += DAY_MS) {
    const v = vol(d);
    run = v > 0 ? run + 1 : 0;
    maxStreak = Math.max(maxStreak, run);
    // Día de la semana en la hora de LBANK: lunes = 0.
    dow[(new Date(d + LBANK_OFFSET_MS).getUTCDay() + 6) % 7] += v;
    vol90 += v;
  }

  const sum = (a, b) => { let s = 0; for (let d = a; d <= b; d += DAY_MS) s += vol(d); return s; };
  const wk = [Math.round(sum(today - 6 * DAY_MS, today)), Math.round(sum(today - 13 * DAY_MS, today - 7 * DAY_MS))];

  const sorted = [...active].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const spikes = sorted.length >= 5 ? active.filter((v) => v > 3 * median).length : 0;

  const rate = feeVol > 0 ? feeSum / feeVol : null;
  const limit = rate == null ? null : Math.round(Math.min(1, Math.max(0, (TAKER - rate) / (TAKER - MAKER))) * 100);

  return {
    d30,
    vol30: Math.round(vol30),
    avg: d30 ? Math.round(vol30 / d30) : 0,
    best,
    streak,
    maxStreak,
    wk,
    dow: vol90 > 0 ? dow.map((v) => Math.round((v / vol90) * 100)) : null,
    limit,
    spikes,
  };
}
