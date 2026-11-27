/* ==========================================================================
   Reto semanal «7 días operando»: cada semana del torneo (lunes 00:00 a
   domingo 23:59, hora de LBANK, UTC+8) es un reto nuevo. Lo completa quien
   opera los 7 días con al menos 20.000 USDT de volumen de futuros cada día.
   El lunes, con el cierre del torneo, los 20 que más volumen hicieron esa
   semana entre los que lo completaron cobran 10 USDT (se paga a mano).
   - El progreso de cada socio sale de su historial diario (src/member.js).
   - Los ganadores los calcula el cierre de la semana (src/torneo/job.js).
   ========================================================================== */

import { DAY_MS } from './history.js';

export const RETO = {
  id: '7-dias',
  desde: '2026-S47', // primera semana del reto semanal
  dias: 7,
  minimo: 20_000,
  premio: 10,
  plazas: 20,
};

/**
 * Progreso en una semana. days: { [inicio del día UTC+8]: volumen };
 * weekFrom: lunes 00:00 (UTC+8) de la semana; now: para saber qué día es hoy.
 * estados: uno por día (lunes a domingo): 1 hecho, -1 fallado (día pasado sin
 * el mínimo), 0 aún no (hoy en curso o futuro). completo: los 7 hechos.
 */
export function retoWeek(days, weekFrom, now, reto = RETO) {
  const estados = [];
  let volumen = 0;
  for (let i = 0; i < reto.dias; i++) {
    const d = weekFrom + i * DAY_MS;
    const v = Number(days?.[d]) || 0;
    volumen += v;
    const past = d + DAY_MS <= now;
    estados.push(v >= reto.minimo ? 1 : past ? -1 : 0);
  }
  const hechos = estados.filter((e) => e === 1).length;
  return { estados, hechos, completo: hechos === reto.dias, fallado: estados.includes(-1), volumen: Math.round(volumen) };
}

/**
 * Ganadores de una semana cerrada. traders: [{ uid, days }]. Devuelve
 * { completaron, ganadores: [{ uid, volumen }] }: los `plazas` con más volumen
 * de los que operaron los 7 días con el mínimo.
 */
export function retoWinners(traders, weekFrom, reto = RETO) {
  const end = weekFrom + reto.dias * DAY_MS;
  const done = traders
    .map((t) => ({ uid: t.uid, ...retoWeek(t.days, weekFrom, end, reto) }))
    .filter((t) => t.completo)
    .sort((a, b) => b.volumen - a.volumen);
  return { completaron: done.length, ganadores: done.slice(0, reto.plazas).map((t) => ({ uid: t.uid, volumen: t.volumen })) };
}
