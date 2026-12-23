/* ==========================================================================
   Medición temporal: ¿cada cuánto actualizan LBANK y BingX el volumen, el
   depósito y el saldo de cada socio?

   La documentación de las APIs de afiliados no lo dice, así que se mide:
   netlify/functions/frescura-cron.mjs lanza cada 15 minutos
   netlify/functions/frescura-job.mjs, que pregunta lo mismo que la API de
   socios por unos pocos socios que operan (los primeros del ranking del mes)
   y deja una línea de registro {"evento":"frescura", …} con lo que ve. Con
   unos días de líneas se sabe cuándo aparece y cambia cada dato.

   Solo lee (nada se cambia en el exchange). Los socios van anónimos: una
   huella corta del UID con SESSION_SECRET, nunca el UID ni el email.
   Se para sola en FRESCURA_HASTA.
   ========================================================================== */

import { createHmac } from 'node:crypto';
import { lbankGet } from './lbank.js';
import { accountBalance, parseUid, readConfig } from './member.js';
import { bingxConfig, bingxGet, hasBingx } from './bingx.js';
import { checkLbankBudget } from './limits.js';
import { DAY_MS, dayStart } from './history.js';

export const FRESCURA_HASTA = Date.UTC(2026, 11, 28); // 28-12-2026 00:00 UTC
export const SAMPLE_LBANK = 6;
export const SAMPLE_BINGX = 4;
const PACE_MS = 3_000; // por debajo de las 5 consultas cada 10 s de LBANK, con hueco para los socios

export const frescuraKey = (env) => createHmac('sha256', String(env.SESSION_SECRET || '')).update('frescura-job').digest('hex');
const anon = (env, uid) => createHmac('sha256', String(env.SESSION_SECRET || '')).update(`frescura:${uid}`).digest('hex').slice(0, 6);
const num = (v) => (v == null || v === '' ? null : Number(v));
const round = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
// El campo de fecha de un depósito (el nombre cambia según la API).
const timeOf = (d) => num(d?.createTime ?? d?.time ?? d?.updateTime ?? d?.insertTime ?? d?.successTime ?? d?.completeTime) || null;

// Días (inicio en UTC+8) → volumen, de los registros diarios del exchange.
function dayMap(rows, dateKey, amountKey) {
  const out = {};
  for (const r of rows || []) {
    const d = num(r?.[dateKey]);
    if (Number.isFinite(d)) out[new Date(d + 8 * 3_600_000).toISOString().slice(0, 10)] = round(num(r?.[amountKey]) || 0);
  }
  return out;
}

export async function runFrescura({ env, now = Date.now(), tournamentStore, limitStore, accounts = null, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (now >= FRESCURA_HASTA) return { skipped: 'terminada' };
  const today = dayStart(now);
  const from = today - 2 * DAY_MS;
  const out = { at: new Date(now).toISOString(), lbank: [], bingx: [] };

  // LBANK: los primeros del ranking del mes (los que más operan).
  const cfg = readConfig(env);
  if (cfg.apiKey && cfg.secretKey && tournamentStore) {
    let ranking = null;
    try {
      ranking = await tournamentStore.get(`v1/ranking/${new Date(now + 8 * 3_600_000).toISOString().slice(0, 7)}`);
    } catch {}
    const uids = (ranking?.traders || []).slice(0, SAMPLE_LBANK).map((t) => t.uid);
    let last = 0;
    const get = async (path, params) => {
      for (let i = 0; i < 4; i++) {
        const wait = last + PACE_MS - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();
        // Cuenta en el cupo de LBANK de la API; si está lleno, espera.
        if (limitStore && (await checkLbankBudget({ now: Date.now(), store: limitStore, refresh: true }).catch(() => false))) {
          await sleep(10_000);
          continue;
        }
        return lbankGet(path, params, { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 15_000 });
      }
      throw new Error('cupo de LBANK lleno');
    };
    for (const uid of uids) {
      const id = parseUid(uid);
      if (!id) continue;
      const row = { u: anon(env, uid) };
      try {
        const info = await get('/affiliate-api/v2/invite/user/info', id);
        row.depositoHoy = info?.deposit === true || info?.deposit === 'true';
        row.saldo = round(accountBalance(info));
        const trade = await get('/affiliate-api/v2/trade/user', { ...id, tradeType: '1', startTime: from, endTime: now });
        row.vol = dayMap(trade, 'statsDate', 'tradeAmt');
        row.com = dayMap(trade, 'statsDate', 'feeAmt');
        row.totalDep = round(num((await get('/affiliate-api/v2/money/net/deposit/total', id))?.totalDeposit));
        const list = await get('/affiliate-api/v2/money/detail/list', { ...id, userType: 'SELF', subInOutType: 'IN_DEPOSIT', startTime: now - 7 * DAY_MS, endTime: now, start: 0, pageSize: 100 });
        const deps = Array.isArray(list) ? list : [];
        row.dep7 = deps.length;
        row.dep7Ultimo = deps.map(timeOf).filter(Boolean).sort((a, b) => b - a)[0] || null;
        if (deps[0] && !out.campos) out.campos = Object.keys(deps[0]).sort();
      } catch (err) {
        row.error = String(err?.message || err).slice(0, 120);
      }
      out.lbank.push(row);
    }
  }

  // BingX: las cuentas de BingX verificadas (Supabase).
  if (hasBingx(env) && accounts) {
    let rows = [];
    try {
      rows = (await accounts.all()).filter((a) => a.exchange === 'bingx' && a.verified && !a.master).slice(0, SAMPLE_BINGX);
    } catch {}
    const opts = { ...bingxConfig(env), fetchImpl };
    for (const a of rows) {
      const row = { u: anon(env, a.uid) };
      try {
        const rel = await bingxGet('/openApi/agent/v1/account/inviteRelationCheck', { uid: a.uid }, { ...opts, now: Date.now() });
        row.depositoFlag = rel?.deposit === true;
        row.tradeFlag = rel?.trade === true;
        row.saldo = round(num(rel?.balanceVolume));
        await sleep(1_000);
        const vol = await bingxGet('/openApi/agent/v1/reward/commissionDataList', { uid: a.uid, startTime: from, endTime: now, pageIndex: 1, pageSize: 100 }, { ...opts, now: Date.now() });
        row.vol = dayMap(vol?.list, 'commissionTime', 'swapTradingVolume');
        await sleep(1_000);
        const dep = await bingxGet('/openApi/agent/v1/asset/depositDetailList', { uid: a.uid, bizType: 1, startTime: now - 7 * DAY_MS, endTime: now, pageIndex: 1, pageSize: 100 }, { ...opts, now: Date.now() });
        const list = dep?.list || [];
        row.dep7 = list.length;
        row.dep7Ultimo = list.map(timeOf).filter(Boolean).sort((x, y) => y - x)[0] || null;
        if (list[0] && !out.camposBingx) out.camposBingx = Object.keys(list[0]).sort();
      } catch (err) {
        row.error = String(err?.message || err).slice(0, 120);
      }
      out.bingx.push(row);
      await sleep(1_000);
    }
  }
  return out;
}
