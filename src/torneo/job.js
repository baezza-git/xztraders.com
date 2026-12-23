/* ==========================================================================
   Torneo semanal: actualización diaria y cierre de cada semana, dentro de la
   API de socios (antes eran tareas programadas del repositorio torneos-lbank).

   Ya no corre solo (se quitó torneo-cron.mjs: no hay torneo). Solo lo lanza el
   botón de la página de administración, a través de netlify/functions/torneo-job.mjs, que puede
   tardar hasta 15 minutos: LBANK deja 5 consultas cada 10 s y hay una por
   invitado. Cada vez decide qué toca:
   - Actualizar (provisional): una vez al día, cuando LBANK ya ha publicado el
     día que cerró (hacia las 19:00 UTC). Si aún no lo tiene, lo vuelve a
     intentar las 2 horas siguientes.
   - Cerrar la semana anterior: el lunes a la hora de config.cierre_definitivo
     (09:00 en Madrid). Si LBANK aún no tiene el domingo, se reintenta cada
     hora (como mucho 6 horas; después se cierra con lo que haya).
   Todo se guarda en Netlify Blobs: cada semana con los UID ocultos (lo que ven
   los socios), la lista con los UID completos (solo para pagar los premios) y
   el estado de la última ejecución.
   ========================================================================== */

import { createHmac } from 'node:crypto';
import { lbankGet } from '../lbank.js';
import { readConfig } from '../member.js';
import { TOURNAMENT_CONFIG } from './config.js';
import { SEED_WEEKS } from './seed.js';
import { RETO, retoWinners } from '../reto.js';
import { dayStart, monthStarts } from '../history.js';
import { goalForVolume } from '../tiers.js';
import { buildWeek, finalResultsAt, maskUids, previousWeekId, volumeDropError, weekBounds, weekIdOf } from './lib.js';

const TEAM_PATH = '/affiliate-api/v2/invite/user/team/list';
const TRADE_PATH = '/affiliate-api/v2/trade/user';
const TRADE_TYPES = { todo: 10, spot: 0, futuros: 1 };
const DAY_MS = 86_400_000;
const PUBLISH_HOUR_UTC = 19; // LBANK publica cada día (cierra a las 16:00 UTC) unas horas después
const PACE_MS = 2_500; // 4 consultas cada 10 s: deja hueco a los socios que entran a la vez
const LOCK_MS = 14 * 60_000;
const DAILY_RETRIES = 2;
const CLOSE_GRACE_MS = 6 * 3_600_000;
// LBANK da como mucho 90 días por consulta: hasta ahí se recuperan los UID completos.
const BACKFILL_MS = 84 * DAY_MS;
// Premio por operar: se calcula para todos al terminar cada mes, desde este.
const MONTHS_FROM = '2026-11';
// Mes (2026-11) de un instante, en la hora de LBANK (UTC+8).
const monthIdOf = (ms) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 7);
const nextMonthId = (id) => {
  const [y, m] = id.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};


export const KEYS = {
  index: 'v1/index',
  public: 'v1/public',
  state: 'v1/state',
  week: (id) => `v1/week/${id}`,
  full: (id) => `v1/full/${id}`,
  reto: (id) => `v1/reto/${id}`, // reto semanal «7 días»: ganadores de cada semana cerrada (UID completos)
  month: (id) => `v1/mes/${id}`, // premio por operar de cada mes (2026-11): ganadores con UID completos
  paid: 'v1/pagados', // pagos marcados como hechos en /admin/ ({ clave: instante })
  ranking: (id) => `v1/ranking/${id}`, // ranking del mes (2026-12) por volumen de futuros, UID completos (solo la API)
};

// Ranking mensual de la comunidad (pestaña Ranking): el guardado del mes de `now`.
export async function readRanking(store, now = Date.now()) {
  if (!store) return null;
  return store.get(KEYS.ranking(monthIdOf(now)));
}

// Clave con la que la tarea programada y la API lanzan la función de fondo.
export function jobKey(env) {
  return createHmac('sha256', String(env.SESSION_SECRET || '')).update('torneo-job').digest('base64url');
}

const sortWeeks = (weeks) => weeks.filter(Boolean).sort((a, b) => String(b.id).localeCompare(String(a.id)));

// La primera vez, las semanas que ya estaban publicadas en torneos-lbank.
export async function ensureSeed(store) {
  const index = await store.get(KEYS.index);
  if (Array.isArray(index)) return index;
  for (const week of SEED_WEEKS) await store.set(KEYS.week(week.id), week);
  const ids = SEED_WEEKS.map((w) => w.id);
  await store.set(KEYS.public, { config: TOURNAMENT_CONFIG, semanas: sortWeeks(SEED_WEEKS) });
  await store.set(KEYS.index, ids);
  return ids;
}

// Lo que ven los socios en /api/torneo: config y semanas, la más reciente primero.
// Reto semanal «7 días» de las últimas semanas cerradas: { [semana]: { completaron, ganadores } }.
async function retoWeeks(store, semanas, mask) {
  const out = {};
  for (const w of semanas.filter((w) => w.estado === 'finalizada' && w.id >= RETO.desde).slice(0, 8)) {
    const r = await store.get(KEYS.reto(w.id));
    if (!r) continue;
    const uids = r.ganadores.map((g) => g.uid);
    const shown = mask ? maskUids(uids) : uids;
    out[w.id] = { completaron: r.completaron, ganadores: r.ganadores.map((g, i) => ({ uid: shown[i], volumen: g.volumen })) };
  }
  return out;
}

export async function readTournament(store) {
  if (!store) return { config: TOURNAMENT_CONFIG, semanas: sortWeeks(SEED_WEEKS), reto: { ...RETO, semanas: {} } };
  await ensureSeed(store);
  const data = await store.get(KEYS.public);
  // La configuración, siempre la del código (la guardada puede ser de antes de un cambio).
  const semanas = data?.semanas ? data.semanas : sortWeeks(SEED_WEEKS);
  // Reto semanal: los ganadores con el UID oculto, como el torneo.
  return { config: TOURNAMENT_CONFIG, semanas, reto: { ...RETO, semanas: await retoWeeks(store, semanas, true) } };
}

// Para la página de administración: estado y, por semana, los premiados con su UID completo.
export async function readAdmin(store) {
  const data = await readTournament(store);
  const state = (await store?.get(KEYS.state)) || {};
  const weeks = [];
  for (const w of data.semanas) {
    const full = (await store?.get(KEYS.full(w.id))) || null;
    const nPrizes = (w.premios || []).length;
    weeks.push({
      id: w.id,
      inicio: w.inicio,
      fin: w.fin,
      estado: w.estado,
      prueba: !!w.prueba,
      actualizado: w.actualizado,
      total_participantes: w.total_participantes,
      volumen_total: w.volumen_total,
      // Sin la lista completa (semanas anteriores al cambio), solo los UID ocultos.
      ganadores: (full || w.participantes.filter((p) => p.puesto))
        // Con volumen mínimo, un puesto con premio puede quedar desierto (premio 0).
        .filter((p) => p.puesto && p.puesto <= nPrizes && p.premio > 0)
        .map((p) => ({ puesto: p.puesto, uid: p.uid, uidOculto: p.uidOculto || p.uid, volumen: p.volumen, premio: p.premio, completo: !!full })),
      // Solo para la administración: la clasificación entera con los UID completos.
      clasificacion: full ? full.map((p) => ({ puesto: p.puesto, uid: p.uid, uidOculto: p.uidOculto, volumen: p.volumen, premio: p.premio })) : null,
    });
  }
  // Reto semanal: ganadores de cada semana con los UID completos.
  const reto = { ...RETO, semanas: store ? await retoWeeks(store, data.semanas, false) : {} };
  const pagos = store ? await weeklyPayouts(store, data.semanas) : [];
  // Premio por volumen: cada mes desde MONTHS_FROM, calculado o pendiente (el en curso).
  const meses = [];
  if (store) {
    const now = Date.now();
    for (let id = MONTHS_FROM; id <= monthIdOf(now); id = nextMonthId(id)) {
      const m = await store.get(KEYS.month(id));
      meses.unshift({ mes: id, enCurso: id === monthIdOf(now), calculado: m?.calculado || null, ganadores: m?.ganadores || null });
    }
  }
  // Pagos marcados como hechos (claves «tipo:ref:uid»).
  const pagados = Object.keys((await store?.get(KEYS.paid)) || {});
  return { config: data.config, semanas: data.semanas, weeks, state, reto, pagos, meses, pagados };
}

// La lista de pagos empieza con esta semana (las anteriores ya se pagaron a mano).
const PAYOUTS_FROM = '2026-S47';
const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/*
 * Lo que hay que pagar cada lunes, por semana cerrada (las 8 últimas):
 * - torneo: los premiados de esa semana;
 * - reto semanal «7 días»: los ganadores de esa semana;
 * - premio por operar: los ganadores del mes que terminó esa semana (se paga
 *   a principios del mes siguiente).
 * Cada pago lleva una clave para marcarlo como hecho (KEYS.paid).
 */
export async function weeklyPayouts(store, semanas) {
  const paid = (await store.get(KEYS.paid)) || {};
  const closed = semanas
    .filter((w) => w.estado === 'finalizada' && !w.prueba && w.id >= PAYOUTS_FROM)
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, 8);
  const out = [];
  for (const w of closed) {
    const { from, to } = weekBounds(w.id);
    const items = [];
    for (const p of ((await store.get(KEYS.full(w.id))) || []).filter((p) => p.premio > 0)) {
      items.push({ tipo: 'torneo', ref: w.id, uid: p.uid, detalle: `Torneo semana ${Number(w.id.split('-S')[1])}: ${p.puesto}.º`, importe: p.premio });
    }
    const reto = w.id >= RETO.desde ? await store.get(KEYS.reto(w.id)) : null;
    if (w.id >= RETO.desde && !reto) items.push({ tipo: 'reto', ref: w.id, uid: null, detalle: 'Reto 7 días: aún sin calcular (se calcula con el cierre de la semana)', importe: 0, pendiente: true });
    (reto?.ganadores || []).forEach((g, i) => {
      items.push({ tipo: 'reto', ref: w.id, uid: g.uid, detalle: `Reto 7 días: ${i + 1}.º en volumen (${Math.round(g.volumen / 1000)}K)`, importe: RETO.premio });
    });
    for (let d = from; d <= to; d += DAY_MS) {
      const mid = monthIdOf(d);
      if (mid === monthIdOf(d + DAY_MS) || mid < MONTHS_FROM) continue;
      const name = MONTH_NAMES[Number(mid.slice(5)) - 1];
      const month = await store.get(KEYS.month(mid));
      if (!month) items.push({ tipo: 'mes', ref: mid, uid: null, detalle: `Premio por operar de ${name}: aún sin calcular (se calcula cuando LBANK publica el último día)`, importe: 0, pendiente: true });
      for (const g of month?.ganadores || []) items.push({ tipo: 'mes', ref: mid, uid: g.uid, detalle: `Premio por operar de ${name}: ${g.objetivo}`, importe: g.premio, volumen: g.volumen });
    }
    for (const it of items) {
      it.clave = `${it.tipo}:${it.ref}:${it.uid}`;
      it.pagado = !!paid[it.clave];
    }
    const total = items.reduce((sum, it) => sum + it.importe, 0);
    const lunes = new Date(Date.parse(`${w.fin}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
    out.push({ semana: w.id, inicio: w.inicio, fin: w.fin, lunes, items, total, pendiente: items.filter((it) => !it.pagado).reduce((sum, it) => sum + it.importe, 0) });
  }
  return out;
}

// Marca (o desmarca) un pago como hecho desde /admin/.
export async function markPaid(store, clave, done, now = Date.now()) {
  const paid = (await store.get(KEYS.paid)) || {};
  if (done) paid[clave] = now;
  else delete paid[clave];
  await store.set(KEYS.paid, paid);
}

// Cliente de LBANK con pausas entre consultas y reintentos.
function makeClient(env, fetchImpl, sleep) {
  const cfg = readConfig(env);
  if (!cfg.apiKey || !cfg.secretKey) throw new Error('Faltan LBANK_API_KEY o LBANK_API_SECRET.');
  let last = 0;
  return async (path, params) => {
    for (let attempt = 1; ; attempt++) {
      const wait = last + PACE_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      try {
        return await lbankGet(path, params, { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 20_000 });
      } catch (err) {
        if (attempt >= 4) throw err;
        await sleep(2_000 * 2 ** attempt);
      }
    }
  };
}

async function listTeam(get, now) {
  const members = [];
  for (let start = 0; ; start += 100) {
    const page = (await get(TEAM_PATH, { startTime: Date.UTC(2015, 0, 1), endTime: now, start, pageSize: 100 })) ?? [];
    members.push(...page);
    if (page.length < 100) return members;
  }
}

const sumRows = (rows, from, to) =>
  rows.filter((d) => d.statsDate == null || (Number(d.statsDate) >= from && Number(d.statsDate) <= to)).reduce((sum, d) => sum + (Number(d.tradeAmt) || 0), 0);

// ¿Ha publicado LBANK el día que empieza en `dayStart`? (alguien tiene ese día)
const hasDay = (rowsByUid, dayStart) => [...rowsByUid.values()].some((rows) => rows.some((d) => Number(d.statsDate) === dayStart));

/**
 * action: 'auto' (lo que toque), 'update' (actualizar ya) o 'close' (cerrar
 * la semana anterior ya). force: publica aunque el volumen baje o falte el
 * domingo. Devuelve un resumen; el estado queda en Blobs.
 */
export async function runJob({ env, store, fetchImpl = fetch, now = Date.now(), action = 'auto', force = false, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const config = TOURNAMENT_CONFIG;
  const zone = config.zona_horaria ?? 8;
  const state = (await store.get(KEYS.state)) || {};
  if (state.running && now - state.running < LOCK_MS) return { skipped: 'running' };

  await ensureSeed(store);
  const index = (await store.get(KEYS.index)) || [];
  const published = new Map();
  for (const id of index) published.set(id, await store.get(KEYS.week(id)));

  const curId = weekIdOf(now, zone);
  const prevId = previousWeekId(curId, zone);
  const start = config.inicio_torneo ? Date.parse(`${config.inicio_torneo}T00:00:00Z`) - zone * 3_600_000 : 0;
  const counts = (id) => weekBounds(id, zone).from >= start || !!published.get(id)?.prueba;
  const prev = published.get(prevId);
  const prevOpen = counts(prevId) && prev?.estado !== 'finalizada';
  const closeAt = finalResultsAt(prevId, config);
  const today = Math.floor((now + zone * 3_600_000) / DAY_MS) * DAY_MS - zone * 3_600_000;
  const publishMoment = Math.floor((now - PUBLISH_HOUR_UTC * 3_600_000) / DAY_MS) * DAY_MS + PUBLISH_HOUR_UTC * 3_600_000;

  let closeDue = prevOpen && closeAt != null && now >= closeAt;
  let dailyDue = !state.dailyDoneAt || state.dailyDoneAt < publishMoment;
  // Ranking del mes: con cada actualización diaria y, si falta (mes nuevo o recién estrenado), en la siguiente pasada.
  const curMonth = monthIdOf(now);
  const curMonthStart = monthStarts(now).current;
  const savedRanking = await store.get(KEYS.ranking(curMonth));
  const rankingDue = !savedRanking || savedRanking.actualizado < publishMoment;
  if (action === 'update') dailyDue = true;
  if (action === 'close') {
    closeDue = prevOpen || force;
    dailyDue = false;
    if (!closeDue) {
      await store.set(KEYS.state, { ...state, lastCheck: now, lastResult: 'ok', log: [`La semana ${prevId} ya está cerrada.`] });
      return { skipped: 'closed' };
    }
  }
  if (!closeDue && !dailyDue && !rankingDue) {
    await store.set(KEYS.state, { ...state, lastCheck: now });
    return { skipped: 'nothing-due' };
  }

  // Semanas cerradas sin la lista de UID completos (las que venían de la web
  // antigua): se recalculan con los datos de LBANK en la misma pasada, sin
  // tocar lo publicado.
  const missingFull = [];
  for (const [id, w] of published) {
    if (w?.estado !== 'finalizada' || !counts(id) || weekBounds(id, zone).from < now - BACKFILL_MS) continue;
    if (!(await store.get(KEYS.full(id)))) missingFull.push(id);
  }

  const tasks = [];
  if (closeDue) tasks.push({ id: prevId, close: true });
  else if (dailyDue && prevOpen) tasks.push({ id: prevId, close: false });
  if (dailyDue && counts(curId)) tasks.push({ id: curId, close: false });

  const log = [];
  await store.set(KEYS.state, { ...state, running: now });
  try {
    const get = makeClient(env, fetchImpl, sleep);
    const team = await listTeam(get, now);
    // El equipo nunca está vacío: si lo está, es un fallo de LBANK y no se publica nada.
    if (!team.length) throw new Error('LBANK no ha devuelto ningún miembro del equipo: no se publica nada.');
    const onlyDirect = config.api?.solo_directos ?? true;
    const tradeType = TRADE_TYPES[config.api?.tipo_volumen ?? 'futuros'] ?? 1;
    const members = team.filter((m) => !onlyDirect || m.directInvitation);
    // Reto semanal: semanas cerradas que aún no tienen sus ganadores.
    const retoMissing = [];
    for (const [id, w] of published) {
      if (w?.estado === 'finalizada' && !w.prueba && id >= RETO.desde && weekBounds(id, zone).from >= now - BACKFILL_MS && !(await store.get(KEYS.reto(id)))) retoMissing.push(id);
    }
    // Premio por operar del mes anterior, si aún no está calculado.
    const prevMonthStart = monthStarts(now).previous;
    const prevMonth = monthIdOf(prevMonthStart);
    const monthDue = prevMonth >= MONTHS_FROM && !(await store.get(KEYS.month(prevMonth)));
    const from = Math.min(curMonthStart, ...[...tasks.map((t) => t.id), ...missingFull].map((id) => weekBounds(id, zone).from), ...retoMissing.map((id) => weekBounds(id, zone).from), ...(monthDue ? [prevMonthStart] : []));
    const to = now;
    const rowsByUid = new Map();
    let asked = 0;
    for (const m of members) {
      const uid = String(m.openId ?? m.numOpenId);
      // "transaction" false: no ha operado nunca, su volumen es 0.
      if (m.transaction === false) rowsByUid.set(uid, []);
      else {
        rowsByUid.set(uid, (await get(TRADE_PATH, { openId: m.openId, tradeType, startTime: from, endTime: to })) ?? []);
        asked++;
      }
    }
    log.push(`Equipo: ${team.length} · participan ${members.length} · consultados ${asked}.`);

    for (const task of tasks) {
      const { from: wFrom, to: wTo } = weekBounds(task.id, zone);
      let close = task.close;
      // Para cerrar, LBANK tiene que tener ya el domingo (o haber esperado bastante).
      if (close && !force && !hasDay(rowsByUid, wTo + 1 - DAY_MS) && now < closeAt + CLOSE_GRACE_MS) {
        close = false;
        log.push(`${task.id}: LBANK aún no tiene el domingo; se actualiza como provisional y se reintenta en una hora.`);
      }
      const traders = members.map((m) => {
        const uid = String(m.openId ?? m.numOpenId);
        return { uid, volumen: sumRows(rowsByUid.get(uid), wFrom, wTo) };
      });
      const old = published.get(task.id);
      const drop = force ? null : volumeDropError(traders, old);
      if (drop) {
        log.push(`${task.id}: ${drop}`);
        continue;
      }
      const prueba = !!old?.prueba;
      const { week, full } = buildWeek(traders, { id: task.id, config, provisional: !close, prueba, prizes: prueba ? [] : undefined, nota: old?.nota ?? null, now });
      await store.set(KEYS.week(task.id), week);
      await store.set(KEYS.full(task.id), full);
      published.set(task.id, week);
      log.push(`${task.id}: ${close ? 'cerrada (ganadores definitivos)' : 'actualizada (provisional)'} · ${week.total_participantes} con volumen · ${Math.round(week.volumen_total)} USDT.`);
    }

    for (const id of missingFull) {
      if (tasks.some((t) => t.id === id)) continue;
      const { from: wFrom, to: wTo } = weekBounds(id, zone);
      const old = published.get(id);
      const traders = members.map((m) => {
        const uid = String(m.openId ?? m.numOpenId);
        return { uid, volumen: sumRows(rowsByUid.get(uid), wFrom, wTo) };
      });
      const { full } = buildWeek(traders, { id, config, provisional: false, prueba: !!old?.prueba, prizes: old?.premios, minimum: old?.volumen_minimo_premio, now });
      await store.set(KEYS.full(id), full);
      log.push(`${id}: UID completos recuperados de LBANK (${full.length} con volumen).`);
    }

    if (monthDue) {
      // Premio por operar del mes anterior: el objetivo más alto de cada socio.
      // Hace falta que LBANK tenga ya su último día (o que hayan pasado 2 días).
      const monthEnd = monthStarts(now).current - 1;
      if (hasDay(rowsByUid, dayStart(monthEnd)) || now > monthEnd + 2 * DAY_MS) {
        const ganadores = members
          .map((m) => {
            const uid = String(m.openId ?? m.numOpenId);
            const volumen = Math.round(sumRows(rowsByUid.get(uid) || [], prevMonthStart, monthEnd));
            const goal = goalForVolume(volumen);
            return goal && { uid, volumen, objetivo: goal.name, premio: goal.prize };
          })
          .filter(Boolean)
          .sort((a, b) => b.premio - a.premio || b.volumen - a.volumen);
        await store.set(KEYS.month(prevMonth), { mes: prevMonth, calculado: now, ganadores });
        log.push(`Premio por operar ${prevMonth}: ${ganadores.length} socios con premio.`);
      }
    }

    // Ranking del mes en curso: volumen de futuros desde el día 1 de cada invitado directo.
    if (rankingDue || dailyDue) {
      const traders = members
        .map((m) => {
          const uid = String(m.openId ?? m.numOpenId);
          return { uid, volumen: Math.round(sumRows(rowsByUid.get(uid) || [], curMonthStart, now)) };
        })
        .filter((t) => t.volumen > 0)
        .sort((a, b) => b.volumen - a.volumen);
      await store.set(KEYS.ranking(curMonth), { mes: curMonth, desde: curMonthStart, actualizado: now, miembros: members.length, traders });
      log.push(`Ranking ${curMonth}: ${traders.length} traders con volumen.`);
    }

    // Reto semanal: ganadores de cada semana recién cerrada (o que se quedó sin calcular).
    for (const id of new Set([...retoMissing, ...tasks.filter((t) => t.close).map((t) => t.id)])) {
      const w = published.get(id);
      if (w?.estado !== 'finalizada' || w.prueba || id < RETO.desde || (await store.get(KEYS.reto(id)))) continue;
      const traders = members.map((m) => {
        const uid = String(m.openId ?? m.numOpenId);
        return { uid, days: Object.fromEntries((rowsByUid.get(uid) || []).map((d) => [Number(d.statsDate), Number(d.tradeAmt) || 0])) };
      });
      const result = retoWinners(traders, weekBounds(id, zone).from);
      await store.set(KEYS.reto(id), { semana: id, calculado: now, ...result });
      log.push(`${id}: reto 7 días · ${result.completaron} lo completan · ${result.ganadores.length} cobran.`);
    }

    const ids = [...published.keys()].sort((a, b) => b.localeCompare(a));
    await store.set(KEYS.index, ids);
    await store.set(KEYS.public, { config, semanas: sortWeeks([...published.values()]) });

    // La actualización diaria vale si LBANK ya tenía el último día cerrado (o tras 2 reintentos).
    const yesterday = today - DAY_MS;
    const complete = !dailyDue || hasDay(rowsByUid, yesterday) || (state.dailyRetries || 0) >= DAILY_RETRIES;
    if (dailyDue && !complete) log.push('LBANK aún no tiene el último día: se reintenta en una hora.');
    await store.set(KEYS.state, {
      ...state,
      running: null,
      lastRun: now,
      lastCheck: now,
      lastResult: 'ok',
      lastAction: action,
      log,
      dailyDoneAt: dailyDue && complete ? now : state.dailyDoneAt,
      dailyRetries: dailyDue ? (complete ? 0 : (state.dailyRetries || 0) + 1) : state.dailyRetries || 0,
    });
    return { ok: true, log };
  } catch (err) {
    log.push(`Error: ${err.message}`);
    await store.set(KEYS.state, { ...state, running: null, lastRun: now, lastCheck: now, lastResult: 'error', lastAction: action, log });
    return { ok: false, log };
  }
}
