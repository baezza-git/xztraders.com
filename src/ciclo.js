/* ==========================================================================
   Calculadora del ciclo de Bitcoin (/socios/ciclo/, GET /api/mercado/ciclo).

   Con el precio diario de BTC desde 2011 (src/data/btc-diario.js + los días
   que faltan, de Bitstamp en directo) y las fechas de los halvings:

   - Cada ciclo empieza en un halving. Techo: el máximo en los 900 días
     siguientes al halving. Suelo: el mínimo entre el techo y el siguiente
     halving.
   - Fases: ALCISTA del halving al techo, BAJISTA del techo al suelo y
     LATERAL (acumulación) del suelo al siguiente halving.
   - Con lo que duró cada fase en los ciclos cerrados (mínimo, media y
     máximo) se proyecta el ciclo actual: ventana del suelo, próximo halving
     (con la altura de bloque de mempool.space) y ventana del próximo techo.
   - Indicadores de suelo y de techo (0–100): cuánto se parece el momento
     actual a los suelos y techos anteriores, por tiempo y por caída.

   Es estadística de los ciclos pasados, no una predicción.
   ========================================================================== */

import { BTC_DIARIO } from './data/btc-diario.js';
import { log } from './log.js';

export const DAY = 86_400;
const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 1000;

// Halvings (bloques 210.000, 420.000, 630.000 y 840.000).
export const HALVINGS = [
  { t: day('2012-11-28'), bloque: 210_000 },
  { t: day('2016-07-09'), bloque: 420_000 },
  { t: day('2020-05-11'), bloque: 630_000 },
  { t: day('2024-04-20'), bloque: 840_000 },
];
export const NEXT_HALVING_BLOCK = 1_050_000;
const BLOCK_SECONDS = 600;

// Ventana para buscar el techo tras el halving, y cuándo se da por bueno.
const TOP_WINDOW_DAYS = 900;
const TOP_CONFIRM_DAYS = 90; // 3 meses sin superarlo…
const TOP_CONFIRM_DROP = 0.3; // …y un 30 % por debajo
const BOTTOM_CONFIRM_DAYS = 120; // 4 meses sin perderlo

const round = (v) => (v >= 1000 ? Math.round(v) : Math.round(v * 100) / 100);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function stats(values) {
  const list = values.filter((v) => Number.isFinite(v));
  if (!list.length) return null;
  return { min: Math.min(...list), max: Math.max(...list), media: Math.round(list.reduce((a, b) => a + b, 0) / list.length), n: list.length };
}

// Recta por mínimos cuadrados (x = 1, 2, 3…) y su valor en el siguiente.
function nextInTrend(values) {
  const n = values.length;
  if (n < 2) return values[0] ?? null;
  const xs = values.map((_, i) => i + 1);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = values.reduce((a, b) => a + b, 0) / n;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (values[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return my + slope * (n + 1 - mx);
}

// Une el histórico con los días nuevos (por fecha; el nuevo manda).
export function mergeDaily(base, extra = []) {
  const map = new Map(base.map((r) => [r[0], r]));
  for (const r of extra) if (Number.isFinite(r[0]) && r[1] > 0 && r[2] > 0 && r[3] > 0) map.set(r[0], r);
  return [...map.values()].sort((a, b) => a[0] - b[0]);
}

const highest = (rows) => rows.reduce((m, r) => (r[1] > m[1] ? r : m), rows[0]);
const lowest = (rows) => rows.reduce((m, r) => (r[2] < m[2] ? r : m), rows[0]);

/**
 * El análisis completo. `daily`: [t, máximo, mínimo, cierre] por día.
 * `nextHalving`: { t, bloque } estimado. `now`: segundos.
 */
export function analyzeCycles(daily, { now, nextHalving }) {
  const last = daily.at(-1);
  const price = { t: last[0], precio: last[3] };
  const days = (a, b) => Math.round((b - a) / DAY);

  // Suelo de partida: el mínimo antes del primer halving (nov. 2011).
  const pre = daily.filter((r) => r[0] < HALVINGS[0].t);
  let prevBottom = lowest(pre);

  const ciclos = [];
  for (let k = 0; k < HALVINGS.length; k++) {
    const h = HALVINGS[k];
    const nextH = HALVINGS[k + 1]?.t ?? Infinity;
    const rows = daily.filter((r) => r[0] >= h.t && r[0] < nextH);
    if (!rows.length) break;
    const candidates = rows.filter((r) => r[0] <= h.t + TOP_WINDOW_DAYS * DAY);
    const top = highest(candidates);
    const closed = Number.isFinite(nextH);
    const topConfirmed = closed || (days(top[0], price.t) >= TOP_CONFIRM_DAYS && price.precio <= top[1] * (1 - TOP_CONFIRM_DROP));
    const ciclo = {
      n: k + 1,
      halving: { t: h.t, bloque: h.bloque },
      inicio: { t: prevBottom[0], precio: round(prevBottom[2]) }, // suelo del ciclo anterior
      techo: { t: top[0], precio: round(top[1]), confirmado: topConfirmed },
      suelo: null,
      dias: { lateralPrevio: days(prevBottom[0], h.t), alcista: days(h.t, top[0]), bajista: null, lateral: null },
      subida: Math.round((top[1] / prevBottom[2]) * 10) / 10, // veces desde el suelo anterior
      caida: null, // % del techo al suelo
      cerrado: closed,
    };
    if (topConfirmed) {
      const bottom = lowest(rows.filter((r) => r[0] >= top[0]));
      const bottomConfirmed = closed || days(bottom[0], price.t) >= BOTTOM_CONFIRM_DAYS;
      ciclo.suelo = { t: bottom[0], precio: round(bottom[2]), confirmado: bottomConfirmed };
      ciclo.dias.bajista = days(top[0], bottom[0]);
      ciclo.caida = Math.round((bottom[2] / top[1] - 1) * 1000) / 10;
      if (closed) ciclo.dias.lateral = days(bottom[0], nextH);
      if (bottomConfirmed) prevBottom = bottom;
    }
    ciclos.push(ciclo);
  }

  // Duraciones de los ciclos con la fase terminada.
  const done = (c, phase) => (phase === 'bajista' ? c.suelo?.confirmado : phase === 'alcista' ? c.techo.confirmado : c.cerrado);
  const medias = {
    alcista: stats(ciclos.filter((c) => done(c, 'alcista')).map((c) => c.dias.alcista)),
    bajista: stats(ciclos.filter((c) => done(c, 'bajista')).map((c) => c.dias.bajista)),
    lateral: stats(ciclos.map((c) => c.dias.lateralPrevio)),
  };
  const caidas = ciclos.filter((c) => c.suelo?.confirmado).map((c) => c.caida);
  const caidaTendencia = caidas.length ? Math.round(nextInTrend(caidas) * 10) / 10 : null;
  const caidaMedia = caidas.length ? Math.round((caidas.reduce((a, b) => a + b, 0) / caidas.length) * 10) / 10 : null;

  // Fases, para pintarlas: las pasadas y la de ahora (hasta hoy).
  const fases = [];
  const firstBottom = ciclos[0].inicio.t;
  fases.push({ tipo: 'lateral', desde: firstBottom, hasta: HALVINGS[0].t });
  for (const c of ciclos) {
    const actual = !c.cerrado;
    const topT = c.techo.t;
    fases.push({ tipo: 'alcista', desde: c.halving.t, hasta: c.techo.confirmado ? topT : price.t, enCurso: !c.techo.confirmado });
    if (!c.techo.confirmado) continue;
    const bottomT = c.suelo.t;
    fases.push({ tipo: 'bajista', desde: topT, hasta: c.suelo.confirmado ? bottomT : price.t, enCurso: !c.suelo.confirmado });
    if (c.suelo.confirmado) fases.push({ tipo: 'lateral', desde: bottomT, hasta: actual ? price.t : HALVINGS[c.n]?.t, enCurso: actual });
  }

  // Ciclo actual y proyección.
  const cur = ciclos.at(-1);
  let fase;
  if (!cur.techo.confirmado) fase = 'alcista';
  else if (!cur.suelo.confirmado) fase = 'bajista';
  else fase = 'lateral';
  const faseDesde = fase === 'alcista' ? cur.halving.t : fase === 'bajista' ? cur.techo.t : cur.suelo.t;

  const proy = [];
  const win = (from, st) => st && { desde: from + st.min * DAY, hasta: from + st.max * DAY, media: from + st.media * DAY };
  let suelo = null;
  if (fase === 'bajista' || fase === 'alcista') {
    // Suelo: por tiempo (duración de los bajistas) y por precio (caída).
    const topT = fase === 'bajista' ? cur.techo.t : null;
    const ventana = topT ? win(topT, medias.bajista) : null;
    const topP = cur.techo.precio;
    suelo = {
      ventana,
      minimoActual: fase === 'bajista' ? { t: cur.suelo.t, precio: cur.suelo.precio, caida: cur.caida } : null,
      escenarios: fase === 'bajista' ? [
        caidaTendencia !== null && { id: 'tendencia', caida: caidaTendencia, precio: round(topP * (1 + caidaTendencia / 100)) },
        caidaMedia !== null && { id: 'media', caida: caidaMedia, precio: round(topP * (1 + caidaMedia / 100)) },
      ].filter(Boolean) : [],
    };
    if (ventana) proy.push({ tipo: 'suelo', desde: ventana.desde, hasta: ventana.hasta, media: ventana.media });
  }
  // Lateral hasta el próximo halving (desde el suelo, el real o el estimado).
  const bottomRef = fase === 'lateral' ? cur.suelo.t : fase === 'bajista' ? Math.max(cur.suelo.t, suelo?.ventana?.media ?? cur.suelo.t) : null;
  if (bottomRef && nextHalving.t > price.t) proy.push({ tipo: 'lateral', desde: Math.max(bottomRef, price.t), hasta: nextHalving.t });
  // Próximo techo: tras el próximo halving (o tras el actual, si aún no hay techo).
  const techoBase = fase === 'alcista' ? cur.halving.t : nextHalving.t;
  const techo = win(techoBase, medias.alcista);
  if (techo) {
    if (fase !== 'alcista') proy.push({ tipo: 'alcista', desde: nextHalving.t, hasta: techo.media });
    proy.push({ tipo: 'techo', desde: techo.desde, hasta: techo.hasta, media: techo.media });
  }

  // Indicadores 0–100.
  const caidaHoy = Math.round((price.precio / cur.techo.precio - 1) * 1000) / 10;
  let indicadorSuelo = null;
  let indicadorTecho = null;
  if (fase === 'bajista' && medias.bajista) {
    const dSince = days(cur.techo.t, price.t);
    const start = medias.bajista.media * 0.6;
    const tiempo = clamp01((dSince - start) / (medias.bajista.max - start));
    const precio = caidaTendencia ? clamp01(Math.max(-cur.caida, -caidaHoy) / -caidaTendencia) : 0;
    indicadorSuelo = { valor: Math.round(100 * (0.5 * tiempo + 0.5 * precio)), tiempo: Math.round(tiempo * 100), precio: Math.round(precio * 100) };
    indicadorTecho = { valor: 0, tiempo: 0, precio: 0 };
  } else if (fase === 'lateral') {
    indicadorSuelo = { valor: 100, tiempo: 100, precio: 100, marcado: true };
    indicadorTecho = { valor: 0, tiempo: 0, precio: 0 };
  } else if (medias.alcista) {
    const dSince = days(cur.halving.t, price.t);
    const start = medias.alcista.min * 0.6;
    const tiempo = clamp01((dSince - start) / (medias.alcista.max - start));
    indicadorTecho = { valor: Math.round(100 * tiempo), tiempo: Math.round(tiempo * 100), precio: null };
    indicadorSuelo = { valor: 0, tiempo: 0, precio: 0 };
  }

  return {
    precio: { t: price.t, precio: round(price.precio) },
    actual: {
      ciclo: cur.n,
      fase,
      faseDesde,
      diasEnFase: days(faseDesde, price.t),
      diasDesdeHalving: days(cur.halving.t, price.t),
      techo: cur.techo,
      caidaDesdeTecho: caidaHoy,
      indicadorSuelo,
      indicadorTecho,
    },
    proximoHalving: { ...nextHalving, dias: Math.max(0, days(price.t, nextHalving.t)) },
    proyeccion: { suelo, techo, segmentos: proy },
    medias,
    caidas: { historicas: caidas, tendencia: caidaTendencia, media: caidaMedia },
    ciclos,
    fases,
    halvings: HALVINGS,
    serie: daily.map((r) => [r[0], r[3]]),
    actualizado: now,
  };
}

// ───────────────────────────── Datos en directo

const BITSTAMP = 'https://www.bitstamp.net/api/v2/ohlc/btcusd/';
const MEMPOOL = 'https://mempool.space/api';
const TIMEOUT_MS = 8000;

// Días que faltan desde `since` (segundos), de Bitstamp (1.000 por consulta).
// El de hoy va también, aún abierto: su cierre es el precio de ahora.
export async function fetchRecentDays(since, fetchImpl = fetch, now = Date.now()) {
  const today = Math.floor(now / 1000 / DAY) * DAY;
  const out = [];
  let start = since;
  for (let i = 0; i < 4 && start <= today; i++) {
    const res = await fetchImpl(`${BITSTAMP}?step=86400&limit=1000&start=${start}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Bitstamp: HTTP ${res.status}`);
    const rows = (await res.json())?.data?.ohlc;
    if (!Array.isArray(rows) || !rows.length) break;
    for (const k of rows) {
      const t = Number(k.timestamp);
      const r = [t, Number(k.high), Number(k.low), Number(k.close)];
      if (t >= since && r.every((v) => Number.isFinite(v) && v > 0)) out.push(r);
    }
    const lastT = Number(rows.at(-1).timestamp);
    if (!(lastT >= start)) break;
    start = lastT + DAY;
  }
  return out;
}

// Fecha estimada del próximo halving: bloques que faltan × 10 minutos (el
// objetivo de la red: la dificultad se ajusta para mantenerlo).
export function estimateNextHalving(height, nowSec) {
  const left = Math.max(0, NEXT_HALVING_BLOCK - height);
  return { t: Math.floor((nowSec + left * BLOCK_SECONDS) / DAY) * DAY, bloque: NEXT_HALVING_BLOCK, bloquesQueFaltan: left, estimado: true };
}

// Sin mempool.space: 210.000 bloques a 10 minutos desde el último halving.
export function fallbackNextHalving() {
  const lastH = HALVINGS.at(-1);
  return { t: Math.floor((lastH.t + 210_000 * BLOCK_SECONDS) / DAY) * DAY, bloque: NEXT_HALVING_BLOCK, bloquesQueFaltan: null, estimado: true };
}

export async function fetchNextHalving(fetchImpl = fetch, now = Date.now()) {
  const res = await fetchImpl(`${MEMPOOL}/blocks/tip/height`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`mempool.space: HTTP ${res.status}`);
  const height = Number((await res.text()).trim());
  if (!Number.isInteger(height) || height < HALVINGS.at(-1).bloque || height > NEXT_HALVING_BLOCK + 500_000) throw new Error('mempool.space: altura rara');
  return estimateNextHalving(height, Math.floor(now / 1000));
}

// Todo junto: histórico + días nuevos + próximo halving. Si falla algo de
// fuera, se sigue con lo que hay (el histórico guardado y la estimación).
export async function loadCycle(fetchImpl = fetch, now = Date.now()) {
  const lastT = BTC_DIARIO.at(-1)[0];
  let extra = [];
  try {
    extra = await fetchRecentDays(lastT + DAY, fetchImpl, now);
  } catch (err) {
    log('aviso', 'ciclo_fuente_fallo', { error: err.message });
  }
  let nextHalving;
  try {
    nextHalving = await fetchNextHalving(fetchImpl, now);
  } catch (err) {
    log('aviso', 'ciclo_fuente_fallo', { error: err.message });
    nextHalving = fallbackNextHalving();
  }
  return analyzeCycles(mergeDaily(BTC_DIARIO, extra), { now: Math.floor(now / 1000), nextHalving });
}
