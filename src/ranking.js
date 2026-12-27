/* ==========================================================================
   Ranking semanal de volumen de futuros en LBANK (/socios/ranking/).

   Solo los socios de la web: cuentas confirmadas de LBANK, sin la master.
   Cada hora (netlify/functions/ranking-cron.mjs → ranking-job.mjs, en
   segundo plano) se pregunta a LBANK, socio a socio y despacio (comparte el
   límite de 5 consultas cada 10 s con las entradas de los socios),
   /future/tradeTotalNew (userType SELF) desde el lunes a las 00:00 de China
   (la semana de LBANK) hasta ahora. LBANK lo da por horas cerradas (~:34),
   por eso la tarea va a las :41. El resultado se guarda en Blobs
   (v1/ranking) y GET /api/ranking lo sirve a los socios.

   Privacidad: nunca sale el UID entero. Sale el alias del socio (Mi perfil)
   o, si no tiene, el UID con asteriscos (maskUid), hecho aquí, en el
   servidor. Ni emails ni ids de cuenta en la respuesta.
   ========================================================================== */

import { createHmac } from 'node:crypto';
import { lbankGet } from './lbank.js';
import { parseUid, readConfig } from './member.js';
import { cleanAlias } from './perfil.js';
import { DAY_MS, LBANK_OFFSET_MS, dayStart } from './history.js';
import { log } from './log.js';

export const RANKING = {
  key: 'v1/ranking',
  top: 50,
  paceMs: 2_500, // ~4 consultas cada 10 s: deja sitio a las entradas de los socios
  retryMs: 10_000,
  budgetMs: 12 * 60_000, // la función de fondo corta a los 15 min
  cacheMs: 60_000,
  staleMs: 3 * 3_600_000, // más de 3 h sin actualizar: la web lo dice
};
const FUTURES_TOTAL_PATH = '/affiliate-api/v2/future/tradeTotalNew';

// Clave de ranking-cron → ranking-job (no es pública).
export const rankingJobKey = (env) => createHmac('sha256', String(env.SESSION_SECRET || '')).update('ranking-job').digest('base64url');

// LBANK: «el UID no existe o no está en tu equipo» (no se registró con tu
// enlace). No es un fallo: ese socio no tiene volumen en el ranking.
export const NOT_IN_TEAM = /不存在|不是您团队|无权查询|not (exist|in your team)/i;
const notInTeam = (err) => NOT_IN_TEAM.test(String(err?.message || ''));

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errText = (err) => String(err?.message || err).slice(0, 160);

// Lunes a las 00:00 de China (UTC+8) de la semana que contiene `now`.
export function weekStart(now) {
  const day = dayStart(now);
  const dow = new Date(day + LBANK_OFFSET_MS).getUTCDay(); // 0 = domingo
  return day - ((dow + 6) % 7) * DAY_MS;
}

// UID con asteriscos: se ven los 2 primeros y los 2 últimos (1 y 1 si es corto).
export function maskUid(uid) {
  const s = String(uid ?? '').replace(/\s+/g, '');
  if (s.length < 5) return '****';
  const keep = s.length >= 7 ? 2 : 1;
  return `${s.slice(0, keep)}****${s.slice(-keep)}`;
}

// Nombre público: el alias válido o el UID con asteriscos.
export function publicName(account) {
  const alias = typeof account?.alias === 'string' ? cleanAlias(account.alias) : null;
  return alias || maskUid(account?.uid);
}

// Cuentas que entran: LBANK, confirmadas, sin master, con UID válido; una por UID.
export function rankingAccounts(list) {
  const seen = new Map();
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || a.master === true || a.verified !== true || (a.exchange && a.exchange !== 'lbank')) continue;
    const id = parseUid(a.uid);
    if (!id) continue;
    const uid = id.openId || id.numOpenId;
    const prev = seen.get(uid);
    const hasAlias = (x) => typeof x?.alias === 'string' && Boolean(cleanAlias(x.alias));
    if (!prev || (!hasAlias(prev) && hasAlias(a))) seen.set(uid, { ...a, uid, ask: id });
  }
  return [...seen.values()];
}

/**
 * Calcula el ranking de la semana y lo guarda en `store` (v1/ranking).
 * Si un socio falla (LBANK caído, sin tiempo), se reutiliza su cifra de la
 * pasada anterior de la misma semana. Devuelve lo guardado.
 */
export async function buildRanking({ env, accounts, store, fetchImpl = fetch, now = Date.now(), sleep = realSleep, clock = Date.now }) {
  const cfg = readConfig(env);
  if (!cfg.apiKey || !cfg.secretKey) throw new Error('LBANK sin configurar');
  if (!accounts?.forRanking) throw new Error('sin cuentas');
  const semana = weekStart(now);
  const prev = store ? await store.get(RANKING.key).catch(() => null) : null;
  const prevVol = new Map(prev?.semana === semana ? (prev.filas || []).map((f) => [f.uid, f.volumen]) : []);
  const list = rankingAccounts(await accounts.forRanking());
  const deadline = clock() + RANKING.budgetMs;
  const ask = async (who) => {
    const params = { ...who.ask, userType: 'SELF', startTime: semana, endTime: now };
    const opts = { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 8_000 };
    try {
      return await lbankGet(FUTURES_TOTAL_PATH, params, opts);
    } catch (err) {
      // Una vez más, pasado el límite de LBANK (10 s). Fuera del equipo, no.
      if (notInTeam(err) || clock() + RANKING.retryMs > deadline) throw err;
      await sleep(RANKING.retryMs);
      return lbankGet(FUTURES_TOTAL_PATH, params, opts);
    }
  };
  const filas = [];
  let fallos = 0;
  let fuera = 0;
  let sinTiempo = 0;
  let ultimoError = null;
  for (const who of list) {
    let volumen;
    if (clock() > deadline) {
      sinTiempo += 1;
      volumen = prevVol.get(who.uid);
    } else {
      await sleep(RANKING.paceMs);
      try {
        const data = await ask(who);
        const v = Math.abs(Number(data?.turnover));
        volumen = Number.isFinite(v) ? v : 0;
      } catch (err) {
        if (notInTeam(err)) {
          fuera += 1;
          volumen = 0;
        } else {
          fallos += 1;
          ultimoError = errText(err);
          volumen = prevVol.get(who.uid);
        }
      }
    }
    if (volumen > 0) filas.push({ id: who.id, uid: who.uid, nombre: publicName(who), volumen: Math.round(volumen * 100) / 100 });
  }
  filas.sort((a, b) => b.volumen - a.volumen || String(a.nombre).localeCompare(String(b.nombre)));
  const data = { semana, fin: semana + 7 * DAY_MS, actualizado: now, socios: list.length, filas };
  // Todo falló (LBANK caído): no se pisa lo bueno que había.
  const todoMal = list.length > 0 && fallos + sinTiempo === list.length - fuera && fallos + sinTiempo > 0 && prev?.semana === semana;
  if (store && !todoMal) await store.set(RANKING.key, data);
  log(fallos || sinTiempo ? 'aviso' : 'info', fallos || sinTiempo ? 'ranking_incompleto' : 'ranking_ok', { socios: list.length, con_volumen: filas.length, fuera_del_equipo: fuera, fallos, sin_tiempo: sinTiempo, ...(ultimoError ? { error: ultimoError } : {}) });
  return todoMal ? prev : data;
}

/**
 * Lo que ve un socio (GET /api/ranking): el top con nombre público y
 * volumen, y su puesto. Sin UIDs enteros ni ids de cuenta.
 * `me`: { acc, uid } de su sesión.
 */
export function rankingView(saved, me, now = Date.now()) {
  const semana = weekStart(now);
  const fin = semana + 7 * DAY_MS;
  // Sin datos o de otra semana: la semana empieza de cero.
  if (!saved || saved.semana !== semana || !Array.isArray(saved.filas)) return { ok: true, semana, fin, actualizado: null, total: 0, top: [], yo: null };
  const filas = saved.filas;
  const mine = (f) => (me?.acc != null && f.id === me.acc) || (me?.uid && String(f.uid).toUpperCase() === String(me.uid).toUpperCase());
  const idx = filas.findIndex(mine);
  const top = filas.slice(0, RANKING.top).map((f, i) => ({ puesto: i + 1, nombre: f.nombre, volumen: f.volumen, ...(i === idx ? { yo: true } : {}) }));
  let yo = null;
  if (idx >= 0) {
    const f = filas[idx];
    const ahead = idx > 0 ? filas[idx - 1] : null;
    yo = { puesto: idx + 1, nombre: f.nombre, volumen: f.volumen, faltan: ahead ? Math.max(0, Math.round((ahead.volumen - f.volumen) * 100) / 100) : 0 };
  }
  const stale = now - Number(saved.actualizado) > RANKING.staleMs;
  return { ok: true, semana, fin, actualizado: saved.actualizado, total: filas.length, top, yo, ...(stale ? { atrasado: true } : {}) };
}
