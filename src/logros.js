/* ==========================================================================
   Logros (/socios/logros/, GET /api/logros): tarjetas coleccionables que se
   «mintean» al conseguirlas. Cada una tiene rareza, número de serie (el orden
   en que los socios la han conseguido) y cuántos socios la tienen.

   Se calculan con el historial diario de volumen del socio (el que guarda
   src/history.js en Blobs), su sesión, el torneo y el ranking del mes. Una vez
   conseguido, un logro no se pierde: se guarda en Blobs con su fecha y serie.
   ========================================================================== */

import { DAY_MS, monthStarts } from './history.js';

export const RAREZAS = {
  comun: { nombre: 'Común', orden: 1 },
  rara: { nombre: 'Rara', orden: 2 },
  epica: { nombre: 'Épica', orden: 3 },
  legendaria: { nombre: 'Legendaria', orden: 4 },
  mitica: { nombre: 'Mítica', orden: 5 },
};

/*
 * Catálogo. `valor(ctx)` da el progreso actual y `meta` el objetivo (se
 * consigue con valor >= meta). `formato`: 'usdt' | 'dias' | 'puesto' | 'si'.
 * Para los de puesto (menos es mejor) se guarda el mejor puesto y la meta es
 * el puesto máximo.
 */
export const LOGROS = [
  // Volumen acumulado
  { id: 'primer-trade', grupo: 'Volumen', emoji: '⚡', nombre: 'Primera operación', texto: 'Tu primera operación de futuros con XZ TRADERS.', rareza: 'comun', meta: 1, formato: 'usdt', valor: (c) => c.lifetime },
  { id: 'vol-100k', grupo: 'Volumen', emoji: '🥉', nombre: 'Club 100K', texto: '100.000 USDT de volumen acumulado.', rareza: 'comun', meta: 100_000, formato: 'usdt', valor: (c) => c.lifetime },
  { id: 'vol-1m', grupo: 'Volumen', emoji: '💎', nombre: 'Millonario', texto: '1 millón de USDT de volumen acumulado.', rareza: 'rara', meta: 1_000_000, formato: 'usdt', valor: (c) => c.lifetime },
  { id: 'vol-10m', grupo: 'Volumen', emoji: '🐋', nombre: 'Ballena', texto: '10 millones de USDT de volumen acumulado.', rareza: 'epica', meta: 10_000_000, formato: 'usdt', valor: (c) => c.lifetime },
  { id: 'vol-50m', grupo: 'Volumen', emoji: '🔱', nombre: 'Leviatán', texto: '50 millones de USDT de volumen acumulado.', rareza: 'legendaria', meta: 50_000_000, formato: 'usdt', valor: (c) => c.lifetime },
  { id: 'vol-100m', grupo: 'Volumen', emoji: '👑', nombre: 'Leyenda XZ', texto: '100 millones de USDT de volumen acumulado.', rareza: 'mitica', meta: 100_000_000, formato: 'usdt', valor: (c) => c.lifetime },
  // Mejor mes
  { id: 'mes-1m', grupo: 'Mes', emoji: '🚀', nombre: 'Mes de 1M', texto: '1 millón de USDT de volumen en un mismo mes.', rareza: 'rara', meta: 1_000_000, formato: 'usdt', valor: (c) => c.bestMonth },
  { id: 'mes-5m', grupo: 'Mes', emoji: '💰', nombre: 'Mes de premio', texto: '5 millones en un mes: el primer premio por operar.', rareza: 'epica', meta: 5_000_000, formato: 'usdt', valor: (c) => c.bestMonth },
  { id: 'mes-30m', grupo: 'Mes', emoji: '🌋', nombre: 'Mes histórico', texto: '30 millones de USDT de volumen en un mismo mes.', rareza: 'legendaria', meta: 30_000_000, formato: 'usdt', valor: (c) => c.bestMonth },
  // Constancia
  { id: 'racha-3', grupo: 'Constancia', emoji: '🔥', nombre: 'En racha', texto: '3 días seguidos operando.', rareza: 'comun', meta: 3, formato: 'dias', valor: (c) => c.bestStreak },
  { id: 'racha-7', grupo: 'Constancia', emoji: '📆', nombre: 'Semana perfecta', texto: '7 días seguidos operando.', rareza: 'rara', meta: 7, formato: 'dias', valor: (c) => c.bestStreak },
  { id: 'dias-20', grupo: 'Constancia', emoji: '🧠', nombre: 'Disciplina', texto: '20 días operados en un mismo mes.', rareza: 'epica', meta: 20, formato: 'dias', valor: (c) => c.bestMonthDays },
  { id: 'racha-30', grupo: 'Constancia', emoji: '☄️', nombre: 'Imparable', texto: '30 días seguidos operando.', rareza: 'legendaria', meta: 30, formato: 'dias', valor: (c) => c.bestStreak },
  // Competición
  { id: 'top10-ranking', grupo: 'Competición', emoji: '🏅', nombre: 'Top 10 de la comunidad', texto: 'Entre los 10 primeros del ranking del mes.', rareza: 'epica', meta: 10, formato: 'puesto', valor: (c) => c.rankingPos },
  { id: 'top10-torneo', grupo: 'Competición', emoji: '🎯', nombre: 'Top 10 del torneo', texto: 'Entre los 10 primeros de una semana del torneo.', rareza: 'rara', meta: 10, formato: 'puesto', valor: (c) => c.tournamentBest },
  { id: 'podio-torneo', grupo: 'Competición', emoji: '🥈', nombre: 'Podio semanal', texto: 'En el podio de una semana del torneo.', rareza: 'epica', meta: 3, formato: 'puesto', valor: (c) => c.tournamentBest },
  { id: 'gana-torneo', grupo: 'Competición', emoji: '🏆', nombre: 'Campeón semanal', texto: 'Ganador de una semana del torneo.', rareza: 'legendaria', meta: 1, formato: 'puesto', valor: (c) => c.tournamentBest },
  // Especiales
  { id: 'fundador', grupo: 'Especiales', emoji: '🗝️', nombre: 'Socio fundador', texto: 'Socio de XZ TRADERS desde 2026. Ya no se puede conseguir después.', rareza: 'legendaria', meta: 1, formato: 'si', valor: (c) => (c.since && c.since < Date.UTC(2027, 0, 1) && c.lifetime > 0 ? 1 : 0) },
];

const done = (l, v) => (l.formato === 'puesto' ? v != null && v <= l.meta : (v ?? 0) >= l.meta);

/**
 * Datos para los logros a partir del historial diario ({ [inicio del día]:
 * volumen }) y de la sesión. Rachas: días seguidos con volumen (sin contar el
 * de hoy si aún no ha operado: la racha sigue viva).
 */
export function achievementContext({ days = {}, stats = {}, tournamentBest = null, rankingPos = null, now = Date.now() }) {
  const dates = Object.keys(days)
    .map(Number)
    .filter((d) => days[d] > 0)
    .sort((a, b) => a - b);
  let bestStreak = 0;
  let run = 0;
  let prev = null;
  for (const d of dates) {
    run = prev !== null && Math.round((d - prev) / DAY_MS) === 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    prev = d;
  }
  // Volumen y días operados por mes (calendario de LBANK).
  const months = new Map();
  for (const d of dates) {
    const m = monthStarts(d + 1).current;
    const cur = months.get(m) || { vol: 0, days: 0 };
    cur.vol += days[d];
    cur.days += 1;
    months.set(m, cur);
  }
  let bestMonth = Math.max(0, stats.month || 0, stats.previousMonth || 0);
  let bestMonthDays = Array.isArray(stats.monthDays) ? stats.monthDays.filter((v) => v > 0).length : 0;
  for (const m of months.values()) {
    bestMonth = Math.max(bestMonth, m.vol);
    bestMonthDays = Math.max(bestMonthDays, m.days);
  }
  const histLifetime = dates.reduce((s, d) => s + days[d], 0);
  return {
    lifetime: Math.max(stats.lifetime || 0, histLifetime),
    bestMonth,
    bestMonthDays,
    bestStreak,
    tournamentBest,
    rankingPos,
    since: stats.since || null,
    now,
  };
}

/**
 * La lista de logros del socio. `saved`: los ya conseguidos ({ id: { at, serie } }).
 * Devuelve { logros, nuevos } (nuevos: ids conseguidos ahora por primera vez).
 */
export function evaluateAchievements(ctx, saved = {}) {
  const nuevos = [];
  const logros = LOGROS.map((l) => {
    const v = l.valor(ctx);
    const got = !!saved[l.id] || done(l, v);
    if (got && !saved[l.id]) nuevos.push(l.id);
    return {
      id: l.id,
      grupo: l.grupo,
      emoji: l.emoji,
      nombre: l.nombre,
      texto: l.texto,
      rareza: l.rareza,
      formato: l.formato,
      meta: l.meta,
      actual: v ?? null,
      conseguido: got,
    };
  });
  return { logros, nuevos };
}
