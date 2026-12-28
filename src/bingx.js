/* ==========================================================================
   Comprobación de un socio en BingX (API de agentes, open-api.bingx.com).
   Claves en BINGX_API_KEY y BINGX_API_SECRET (Netlify), nunca en el código.

   - Firma: HMAC-SHA256 en hexadecimal de la cadena de parámetros (con
     timestamp en ms), que va como &signature=…; la clave, en X-BX-APIKEY.
   - /openApi/agent/v1/account/inviteRelationCheck?uid=…: inviteResult (es
     invitado del agente), directInvitation, deposit, trade, balanceVolume
     (saldo en USDT) y registerDateTime. UID que no existe: code 100450.
   - /openApi/agent/v1/reward/commissionDataList?uid=…&startTime&endTime (ms):
     un registro por día (commissionTime = inicio del día en UTC+8, como
     LBANK) con swapTradingVolume (futuros perpetuos). Máximo 30 días por
     consulta y hasta 366 días atrás.
   - /openApi/agent/v1/asset/depositDetailList?uid=…&bizType=1: depósitos,
     con currencyName y currencyAmountVolume.

   Un socio de BingX solo tiene las ventajas de indicadores (src/tiers.js):
   aquí se cuenta su volumen de futuros (nivel) y el depósito mínimo.
   ========================================================================== */

import { createHmac } from 'node:crypto';
import { DAY_MS, summarize, syncHistory } from './history.js';
import { MIN_DEPOSIT, rankForVolume, tierForVolume } from './tiers.js';
import { log } from './log.js';

export const BINGX_URL = 'https://open-api.bingx.com';
const RELATION_PATH = '/openApi/agent/v1/account/inviteRelationCheck';
const VOLUME_PATH = '/openApi/agent/v1/reward/commissionDataList';
const DEPOSIT_PATH = '/openApi/agent/v1/asset/depositDetailList';
const VOLUME_WINDOW_DAYS = 30; // lo que acepta commissionDataList por consulta
const HISTORY_DAYS = 365; // hasta dónde deja mirar BingX (366 días)
const DEPOSIT_WINDOW_DAYS = 89;
const DEPOSIT_RECHECK_MS = 10 * 60_000;
const NOT_FOUND = 100450;

export class BingXError extends Error {
  constructor(message, { code = null, status = null } = {}) {
    super(message);
    this.name = 'BingXError';
    this.code = code;
    this.status = status;
  }
}

// Solo números (el UID de BingX); también acepta el que se pega con espacios.
export function parseBingxUid(raw) {
  const uid = String(raw ?? '').replace(/\s+/g, '');
  return /^\d{5,20}$/.test(uid) ? uid : null;
}

export function bingxConfig(env) {
  return { apiKey: env.BINGX_API_KEY, secretKey: env.BINGX_API_SECRET, requireDirect: String(env.REQUIRE_DIRECT_INVITE ?? 'true').toLowerCase() !== 'false' };
}

export const hasBingx = (env) => Boolean(env.BINGX_API_KEY && env.BINGX_API_SECRET);

export function bingxSign(query, secretKey) {
  return createHmac('sha256', secretKey).update(query).digest('hex');
}

export async function bingxGet(path, params, { apiKey, secretKey, fetchImpl = fetch, now = Date.now() }) {
  const query = new URLSearchParams({ ...params, timestamp: String(now) }).toString();
  let res;
  try {
    res = await fetchImpl(`${BINGX_URL}${path}?${query}&signature=${bingxSign(query, secretKey)}`, {
      headers: { 'X-BX-APIKEY': apiKey },
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    throw new BingXError(`BingX ${path}: ${err.message}`);
  }
  let body;
  try {
    body = await res.json();
  } catch {
    throw new BingXError(`BingX ${path}: respuesta no válida`, { status: res.status });
  }
  if (body?.code !== 0) throw new BingXError(`BingX ${path}: ${body?.msg || res.status}`, { code: body?.code, status: res.status });
  return body.data;
}

// Depósito mínimo: saldo de 100 USDT o más, o depósitos de USDT o USDC que sumen 100
// en el último año (se mira hacia atrás por tramos y se para al llegar).
async function depositStatus({ uid, relation, options, store, now }) {
  const key = `v2/deposit/bx:${uid}`;
  const saved = store ? await store.get(key) : null;
  if (saved?.ok) return { ok: true, amount: saved.amount ?? null };
  const save = async (ok, amount) => {
    if (store) await store.set(key, { ok, amount, at: now });
    return { ok, amount };
  };
  const balance = Number(relation.balanceVolume) || 0;
  if (balance >= MIN_DEPOSIT) return save(true, null);
  if (saved && now - (Number(saved.at) || 0) < DEPOSIT_RECHECK_MS) return { ok: false, amount: saved.amount ?? 0 };
  if (relation.deposit !== true) return save(false, 0);
  try {
    let total = 0;
    const since = Math.max(Number(relation.registerDateTime) || 0, now - HISTORY_DAYS * DAY_MS);
    for (let end = now; end > since && total < MIN_DEPOSIT; end -= DEPOSIT_WINDOW_DAYS * DAY_MS) {
      const start = Math.max(since, end - DEPOSIT_WINDOW_DAYS * DAY_MS);
      const data = await bingxGet(DEPOSIT_PATH, { uid, bizType: 1, startTime: start, endTime: end, pageIndex: 1, pageSize: 100 }, { ...options, now });
      for (const d of data?.list || []) if (['USDT', 'USDC'].includes(String(d?.currencyName).toUpperCase())) total += Number(d?.currencyAmountVolume) || 0;
    }
    total = Math.round(total * 100) / 100;
    return save(total >= MIN_DEPOSIT, total);
  } catch (err) {
    if (!(err instanceof BingXError)) throw err;
    log('aviso', 'bingx_deposito_sin_comprobar', { error: err.message });
    return { ok: null, amount: saved?.amount ?? null };
  }
}

/**
 * Como checkMember de LBANK: { ok: true, stats } o { ok: false, code } con
 * code not_registered | not_direct. stats lleva exchange: 'bingx'.
 * Los errores de red o de BingX se lanzan como BingXError.
 */
export async function checkBingxMember(uid, config, fetchImpl = fetch, now = Date.now(), store = null) {
  const options = { apiKey: config.apiKey, secretKey: config.secretKey, fetchImpl };
  let relation;
  try {
    relation = await bingxGet(RELATION_PATH, { uid }, { ...options, now });
  } catch (err) {
    if (err instanceof BingXError && err.code === NOT_FOUND) return { ok: false, code: 'not_registered' };
    throw err;
  }
  if (!relation || relation.inviteResult !== true) return { ok: false, code: 'not_registered' };
  if (config.requireDirect && relation.directInvitation !== true) return { ok: false, code: 'not_direct' };

  // Volumen de futuros día a día (en tramos de 30 días; el historial se guarda en Blobs).
  const registered = Number(relation.registerDateTime) || now;
  const since = Math.max(registered, now - HISTORY_DAYS * DAY_MS);
  const history = await syncHistory({
    uid: `bx:${uid}`,
    since,
    now,
    store,
    tradeKey: 'bingx',
    maxWindows: 5, // el año entero de una vez (5 tramos de 90 días)
    fetchDays: async (startTime, endTime) => {
      const out = [];
      for (let from = startTime; from <= endTime; from += VOLUME_WINDOW_DAYS * DAY_MS) {
        const to = Math.min(endTime, from + VOLUME_WINDOW_DAYS * DAY_MS - 1);
        for (let page = 1; page <= 5; page++) {
          const data = await bingxGet(VOLUME_PATH, { uid, startTime: from, endTime: to, pageIndex: page, pageSize: 100 }, { ...options, now });
          const list = data?.list || [];
          for (const d of list) out.push({ statsDate: Number(d.commissionTime), tradeAmt: Number(d.swapTradingVolume) || 0 });
          if (list.length < 100) break;
        }
      }
      return out;
    },
  });

  const totals = summarize(history.days, now);
  const deposit = await depositStatus({ uid, relation, options, store, now });
  return {
    ok: true,
    stats: { exchange: 'bingx', since: registered, deposit, deposited: deposit.ok, ...totals, complete: history.complete, tierId: tierForVolume(totals.lifetime).id, rango: rankForVolume(totals.lifetime)?.nombre ?? null },
  };
}
