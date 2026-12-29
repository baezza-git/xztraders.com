/* ==========================================================================
   Medición temporal: ¿cada cuánto actualizan LBANK y BingX el volumen, el
   depósito y el saldo de cada socio? ¿Cuánto tarda una operación en verse?

   La documentación de las APIs de afiliados no lo dice, así que se mide:
   netlify/functions/frescura-cron.mjs lanza cada 2 minutos
   netlify/functions/frescura-job.mjs, que pregunta lo mismo que la API de
   socios por unos pocos socios que operan y guarda cada respuesta en la
   tabla public.frescura de Supabase (supabase/frescura.sql). Comparando las
   filas seguidas se ve cuándo aparece y cambia cada dato, con 2 minutos de
   precisión.

   - LBANK: los 5 primeros del ranking del mes más las cuentas de socio
     verificadas (como mucho 7). Cada vez, user/info (saldo y señales) y
     trade/user (volumen y comisión por día); cada 12 minutos, también los
     depósitos (total y lista de los últimos 7 días). Además, en cada pasada,
     future/tradeTotalNew (volumen de hoy por horas cerradas) y
     future/tradePageNew (operaciones sueltas de hoy, con su hora).
   - BingX: commissionDataList sin UID (todos los invitados, por día; v1 y,
     para comparar, v2 con businessType perpetualFutures) y,
     de los que operan, inviteRelationCheck; cada 12 minutos, los depósitos.

   Solo lee (nada se cambia en el exchange). Los socios van anónimos: una
   huella corta del UID con SESSION_SECRET, nunca el UID ni el email.
   Se para sola en FRESCURA_HASTA.
   ========================================================================== */

import { createHmac } from 'node:crypto';
import { lbankGet } from './lbank.js';
import { accountBalance, parseUid, readConfig } from './member.js';
import { bingxConfig, bingxGet, hasBingx } from './bingx.js';
import { DAY_MS, dayStart } from './history.js';

export const FRESCURA_HASTA = Date.UTC(2026, 11, 28); // 28-12-2026 00:00 UTC
export const SAMPLE_MAX = 7;
export const SAMPLE_BINGX = 5;
const TEAM_PAGES = 5; // operaciones del equipo: hasta 500 por pasada
const PACE_MS = 2_200; // LBANK: 5 consultas cada 10 s; así queda hueco para los socios
const DEEP_EVERY_MIN = 12;

export const frescuraKey = (env) => createHmac('sha256', String(env.SESSION_SECRET || '')).update('frescura-job').digest('hex');
export const anon = (env, uid) => createHmac('sha256', String(env.SESSION_SECRET || '')).update(`frescura:${uid}`).digest('hex').slice(0, 6);
const num = (v) => (v == null || v === '' ? null : Number(v));
const round = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
const dayId = (ms) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10); // día de LBANK/BingX (UTC+8)
// El campo de fecha de un depósito (el nombre cambia según la API).
const timeOf = (d) => num(d?.createTime ?? d?.time ?? d?.updateTime ?? d?.insertTime ?? d?.successTime ?? d?.completeTime ?? d?.depositTime) || null;
const errText = (err) => String(err?.message || err).slice(0, 160);

// Campos sueltos con números o sí/no (sin nada que identifique a nadie).
const PRIVATE = /id$|uid|name|mail|phone|code|invit|address|sid/i;
function signals(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (PRIVATE.test(k)) continue;
    if (typeof v === 'boolean') out[k] = v;
    else if ((typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) && String(v).length < 20) out[k] = Number(v);
  }
  return out;
}

// Días → importe, de los registros diarios del exchange.
function dayMap(rows, dateKey, amountKey) {
  const out = {};
  for (const r of rows || []) {
    const d = num(r?.[dateKey]);
    if (Number.isFinite(d)) out[dayId(d)] = round((out[dayId(d)] || 0) + (num(r?.[amountKey]) || 0));
  }
  return out;
}

export const isDeepRun = (now) => Math.floor(now / 60_000) % DEEP_EVERY_MIN < 2;

/**
 * Devuelve { rows: [{ at, exchange, u, datos }], resumen } o { skipped }.
 */
export async function runFrescura({ env, now = Date.now(), accounts = null, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = () => Date.now() }) {
  if (now >= FRESCURA_HASTA) return { skipped: 'terminada' };
  const deep = isDeepRun(now);
  const today = dayStart(now);
  const from = today - 2 * DAY_MS;
  const rows = [];
  const meta = { deep, lbank: 0, bingx: 0, errores: [] };
  const push = (exchange, u, datos) => rows.push({ at: new Date(clock()).toISOString(), exchange, u, datos });

  // ---------- LBANK
  const cfg = readConfig(env);
  if (cfg.apiKey && cfg.secretKey) {
    let uids = [];
    try {
      const own = (await accounts?.all()) || [];
      for (const a of own) if (a.exchange === 'lbank' && a.verified && !a.master && a.uid) uids.push(String(a.uid).toUpperCase());
    } catch (err) { // sin log: medición temporal; el error se guarda en la tabla frescura
      meta.errores.push(`cuentas: ${errText(err)}`);
    }
    uids = [...new Set(uids)].slice(0, SAMPLE_MAX);

    let last = 0;
    const get = async (path, params) => {
      const wait = last + PACE_MS - clock();
      if (wait > 0) await sleep(wait);
      last = clock();
      return lbankGet(path, params, { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 15_000 });
    };
    for (const uid of uids) {
      const id = parseUid(uid);
      if (!id) continue;
      const d = {};
      try {
        const info = await get('/affiliate-api/v2/invite/user/info', id);
        d.saldo = round(accountBalance(info));
        d.info = signals(info);
        d.tInfo = clock();
        const trade = await get('/affiliate-api/v2/trade/user', { ...id, tradeType: '1', startTime: from, endTime: now });
        d.vol = dayMap(trade, 'statsDate', 'tradeAmt');
        d.com = dayMap(trade, 'statsDate', 'feeAmt');
        d.tVol = clock();
        // Volumen de futuros de hoy: el documento de LBANK dice que suma las horas cerradas.
        const tot = await get('/affiliate-api/v2/future/tradeTotalNew', { ...id, userType: 'SELF', startTime: today, endTime: now });
        d.hoyVol = round(num(tot?.turnover));
        d.hoyCom = round(num(tot?.fee));
        // Operaciones sueltas de hoy: ¿salen al momento?
        const page = await get('/affiliate-api/v2/future/tradePageNew', { ...id, userType: 'SELF', startTime: today, endTime: now, pageSize: 100, pageNo: 1 });
        const fills = Array.isArray(page?.resultList) ? page.resultList : [];
        d.ops = fills.length;
        d.opsMas = Boolean(page?.hasNext);
        d.opsVol = round(fills.reduce((s, x) => s + (num(x?.turnover) || 0), 0));
        const secs = (k) => Math.max(0, ...fills.map((x) => Number(x?.[k]) || 0)) * 1000 || null;
        d.opsUltima = secs('tradetime');
        d.opsInsertada = secs('inserttime');
        d.tOps = clock();
        if (deep) {
          // Control: las mismas consultas para ayer, que ya cerró.
          const ayer = { ...id, userType: 'SELF', startTime: today - DAY_MS, endTime: today - 1 };
          d.ayerVol = round(num((await get('/affiliate-api/v2/future/tradeTotalNew', ayer))?.turnover));
          const pAyer = await get('/affiliate-api/v2/future/tradePageNew', { ...ayer, pageSize: 100, pageNo: 1 });
          d.ayerOps = Array.isArray(pAyer?.resultList) ? pAyer.resultList.length : null;
          d.totalDep = round(num((await get('/affiliate-api/v2/money/net/deposit/total', id))?.totalDeposit));
          const list = await get('/affiliate-api/v2/money/detail/list', { ...id, userType: 'SELF', subInOutType: 'IN_DEPOSIT', startTime: now - 7 * DAY_MS, endTime: now, start: 0, pageSize: 100 });
          const deps = Array.isArray(list) ? list : [];
          d.dep7 = deps.length;
          d.dep7Suma = round(deps.reduce((s, x) => s + (num(x?.assetNum) || 0), 0));
          d.dep7Ultimo = deps.map(timeOf).filter(Boolean).sort((a, b) => b - a)[0] || null;
          if (deps[0]) d.depCampos = Object.keys(deps[0]).filter((k) => !PRIVATE.test(k)).sort();
        }
      } catch (err) { // sin log: medición temporal; el error se guarda en la tabla frescura
        d.error = errText(err);
      }
      push('lbank', anon(env, uid), d);
      meta.lbank += 1;
    }

    // Equipo entero (dueño de la clave + todos sus invitados): ve cualquier operación de hoy.
    const eq = {};
    try {
      const owner = parseUid((await get('/affiliate-api/v2/userInfo/apiKeyToUid', { apiKey: cfg.apiKey }))?.openId);
      if (!owner) throw new Error('sin dueño de la clave');
      const scope = { ...owner, userType: 'ALL', startTime: today, endTime: now };
      const tot = await get('/affiliate-api/v2/future/tradeTotalNew', scope);
      eq.hoyVol = round(num(tot?.turnover));
      eq.hoyCom = round(num(tot?.fee));
      const fills = [];
      for (let pageNo = 1; pageNo <= TEAM_PAGES; pageNo += 1) {
        const page = await get('/affiliate-api/v2/future/tradePageNew', { ...scope, pageSize: 100, pageNo });
        const list = Array.isArray(page?.resultList) ? page.resultList : [];
        fills.push(...list);
        eq.opsMas = Boolean(page?.hasNext);
        if (!eq.opsMas || !list.length) break;
      }
      eq.ops = fills.length;
      eq.opsVol = round(fills.reduce((s, x) => s + (num(x?.turnover) || 0), 0));
      // Las últimas operaciones: [hora de la operación, hora en que LBANK la guardó, importe]. Sin identificadores.
      eq.ultimas = fills
        .map((x) => [Number(x?.tradetime) * 1000 || 0, Number(x?.inserttime) * 1000 || 0, round(num(x?.turnover))])
        .sort((x, y) => y[0] - x[0])
        .slice(0, 30);
    } catch (err) { // sin log: medición temporal; el error se guarda en la tabla frescura
      eq.error = errText(err);
    }
    push('lbank', 'equipo', eq);
  } else meta.errores.push('lbank: sin claves');

  // ---------- BingX
  meta.bingxConfigurado = hasBingx(env);
  if (hasBingx(env)) {
    const opts = { ...bingxConfig(env), fetchImpl };
    const call = async (path, params) => {
      await sleep(400);
      return bingxGet(path, params, { ...opts, now: clock() });
    };
    // Todos los invitados de una vez (sin UID): volumen por día.
    const byUid = new Map();
    try {
      for (let page = 1; page <= 5; page++) {
        const data = await call('/openApi/agent/v1/reward/commissionDataList', { startTime: from, endTime: now, pageIndex: page, pageSize: 100 });
        const list = data?.list || [];
        for (const r of list) {
          const uid = String(r?.uid ?? '');
          if (!uid) continue;
          if (!byUid.has(uid)) byUid.set(uid, []);
          byUid.get(uid).push(r);
        }
        if (list.length < 100) break;
      }
      const total = {};
      for (const list of byUid.values()) for (const [day, v] of Object.entries(dayMap(list, 'commissionTime', 'swapTradingVolume'))) total[day] = round((total[day] || 0) + v);
      push('bingx', 'todos', { vol: total, invitadosConDatos: byUid.size });
    } catch (err) { // sin log: medición temporal; el error se guarda en la tabla frescura
      meta.errores.push(`bingx lista: ${errText(err)}`);
    }
    // La versión 2 de la misma consulta (la que sale en la documentación actual), para comparar.
    try {
      const total = {};
      let n = 0;
      for (let page = 1; page <= 5; page++) {
        const data = await call('/openApi/agent/v2/reward/commissionDataList', { businessType: 'perpetualFutures', startTime: from, endTime: now, pageIndex: page, pageSize: 100 });
        const list = data?.list || [];
        n += list.length;
        for (const [day, v] of Object.entries(dayMap(list, 'commissionTime', 'tradingVolume'))) total[day] = round((total[day] || 0) + v);
        if (list.length < 100) break;
      }
      push('bingx', 'todos-v2', { vol: total, filas: n });
    } catch (err) { // sin log: medición temporal; el error se guarda en la tabla frescura
      meta.errores.push(`bingx v2: ${errText(err)}`);
    }
    // Los que más operan: su fila con saldo y señales.
    const top = [...byUid.entries()]
      .map(([uid, list]) => [uid, list.reduce((s, r) => s + (num(r?.swapTradingVolume) || 0), 0)])
      .sort((a, b) => b[1] - a[1])
      .slice(0, SAMPLE_BINGX)
      .map(([uid]) => uid);
    for (const uid of top) {
      const d = { vol: dayMap(byUid.get(uid), 'commissionTime', 'swapTradingVolume') };
      try {
        const rel = await call('/openApi/agent/v1/account/inviteRelationCheck', { uid });
        d.saldo = round(num(rel?.balanceVolume));
        d.info = signals(rel);
        if (deep) {
          const dep = await call('/openApi/agent/v1/asset/depositDetailList', { uid, bizType: 1, startTime: now - 7 * DAY_MS, endTime: now, pageIndex: 1, pageSize: 100 });
          const list = dep?.list || [];
          d.dep7 = list.length;
          d.dep7Ultimo = list.map(timeOf).filter(Boolean).sort((a, b) => b - a)[0] || null;
          if (list[0]) d.depCampos = Object.keys(list[0]).filter((k) => !PRIVATE.test(k)).sort();
        }
      } catch (err) { // sin log: medición temporal; el error se guarda en la tabla frescura
        d.error = errText(err);
      }
      push('bingx', anon(env, `bx:${uid}`), d);
      meta.bingx += 1;
    }
  }

  push('meta', 'run', meta);
  return { rows, resumen: { filas: rows.length, ...meta } };
}

// Guarda las filas en public.frescura (Supabase, con la clave de servicio).
export async function saveRows(env, rows, fetchImpl = fetch) {
  if (!rows?.length || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return;
  const key = String(env.SUPABASE_SERVICE_KEY).trim();
  const res = await fetchImpl(`${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1/frescura`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=minimal', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
}
