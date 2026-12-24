/* ==========================================================================
   Consultar un UID de LBANK desde la administración (GET /api/admin/uid):
   volumen y comisión de futuros día a día desde una fecha, lo que pagó de
   verdad (payFee) y el 10 % de su comisión. Vale para cualquier invitado de
   XZ TRADERS, esté o no registrado en la web. No guarda nada.
   ========================================================================== */

import { LBankError, lbankGet } from './lbank.js';
import { DAY_MS, dayStart, LBANK_OFFSET_MS } from './history.js';
import { parseUid } from './member.js';

const USER_INFO_PATH = '/affiliate-api/v2/invite/user/info';
const TRADE_PATH = '/affiliate-api/v2/trade/user';
const FUTURES_TOTAL_PATH = '/affiliate-api/v2/future/tradeTotalNew';
const MONEY_DETAIL_PATH = '/affiliate-api/v2/money/detail/list';
const MOVES_MAX = 100;

// Movimientos de dinero de su cuenta (/money/detail/list). LBANK pide el
// tipo (subInOutType) y solo está documentado IN_DEPOSIT: la administración
// prueba estos, de MOVES_BATCH en MOVES_BATCH, para ver si los reembolsos
// salen por algún lado. Solo campos sencillos (texto corto o número).
export const MOVE_TYPES = ['IN_DEPOSIT', 'IN_REBATE', 'IN_COMMISSION', 'IN_FEE_REBATE', 'IN_REWARD', 'IN_BONUS', 'IN_ACTIVITY', 'IN_AIRDROP', 'IN_TRANSFER', 'IN_INTERNAL_TRANSFER', 'IN_OTHER', 'IN_SYSTEM', 'IN_RETURN', 'IN_RED_PACKET', 'OUT_WITHDRAW', 'OUT_TRANSFER'];
export const MOVES_BATCH = 3;
const MOVES_GAP_MS = 2_200; // LBANK: 5 llamadas cada 10 s
function plainRecord(r) {
  return Object.fromEntries(
    Object.entries(r && typeof r === 'object' ? r : {})
      .filter(([, v]) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 80) || typeof v === 'boolean')
      .slice(0, 20)
  );
}

/**
 * Prueba hasta MOVES_BATCH tipos: { ok: true, tipos: [{ tipo, ok, list }
 * o { tipo, ok: false, error }] } o { ok: false, code }.
 */
export async function lookupMoves({ uid: raw, desde, tipos, now, config, fetchImpl = fetch, sleep = (t) => new Promise((r) => setTimeout(r, t)) }) {
  const id = parseUid(raw);
  if (!id) return { ok: false, code: 'invalid_uid' };
  const from = lookupFrom(desde, now);
  if (from === null) return { ok: false, code: 'bad_date' };
  const list = String(tipos || '')
    .split(',')
    .map((t) => t.trim().toUpperCase())
    .filter((t) => /^[A-Z][A-Z_]{1,39}$/.test(t))
    .slice(0, MOVES_BATCH);
  if (!list.length) return { ok: false, code: 'bad_type' };
  const options = { apiKey: config.apiKey, secretKey: config.secretKey, baseUrl: config.baseUrl, fetchImpl };
  const out = [];
  for (const [i, tipo] of list.entries()) {
    if (i) await sleep(MOVES_GAP_MS);
    try {
      const data = await lbankGet(MONEY_DETAIL_PATH, { ...id, userType: 'SELF', subInOutType: tipo, startTime: from, endTime: now, start: 0, pageSize: MOVES_MAX }, options);
      const rows = Array.isArray(data) ? data : Array.isArray(data?.resultList) ? data.resultList : Array.isArray(data?.list) ? data.list : [];
      out.push({ tipo, ok: true, list: rows.slice(0, MOVES_MAX).map(plainRecord) });
    } catch (err) {
      if (!(err instanceof LBankError)) throw err;
      out.push({ tipo, ok: false, error: String(err.message).slice(0, 160) });
    }
  }
  return { ok: true, tipos: out };
}

export const LOOKUP_MAX_DAYS = 90; // lo que LBANK deja pedir de una vez
export const LOOKUP_SHARE = 0.1; // el 10 % de la comisión

const round = (n, d = 2) => Math.round((Number(n) || 0) * 10 ** d) / 10 ** d;

// 'AAAA-MM-DD' (día de LBANK, UTC+8) → inicio de ese día en ms, o null.
export function lookupFrom(raw, now) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? ''));
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - LBANK_OFFSET_MS;
  if (!Number.isFinite(t) || t > now) return null;
  return Math.max(t, dayStart(now) - (LOOKUP_MAX_DAYS - 1) * DAY_MS);
}

const dateOf = (t) => new Date(t + LBANK_OFFSET_MS).toISOString().slice(0, 10);

/**
 * { ok: true, uid, invited, direct, desde, days: [{ date, volume, fee }],
 *   total: { volume, fee, paid, discount, share }, lbank: { …campos numéricos } }
 * o { ok: false, code: 'invalid_uid' | 'bad_date' }. Los errores de LBANK se lanzan.
 */
export async function lookupUid({ uid: raw, desde, now, config, fetchImpl = fetch }) {
  const id = parseUid(raw);
  if (!id) return { ok: false, code: 'invalid_uid' };
  const from = lookupFrom(desde, now);
  if (from === null) return { ok: false, code: 'bad_date' };
  const options = { apiKey: config.apiKey, secretKey: config.secretKey, baseUrl: config.baseUrl, fetchImpl };
  // Seguidas y no en paralelo: LBANK permite 5 llamadas cada 10 s.
  const info = await lbankGet(USER_INFO_PATH, id, options);
  const invited = info?.inviteResult === true;
  const uid = info?.openId || id.openId || id.numOpenId;
  const base = { ok: true, uid, invited, direct: info?.directInvitation === true, desde: dateOf(from) };
  if (!invited) return { ...base, days: [], total: null, lbank: {} };
  const ask = info.openId ? { openId: info.openId } : id;
  const list = await lbankGet(TRADE_PATH, { ...ask, tradeType: '1', startTime: from, endTime: now }, options);
  const days = (Array.isArray(list) ? list : [])
    .map((d) => ({ t: Number(d?.statsDate), volume: Number(d?.tradeAmt) || 0, fee: Number(d?.feeAmt) || 0 }))
    .filter((d) => Number.isFinite(d.t) && d.t >= from && (d.volume > 0 || d.fee > 0))
    .sort((a, b) => b.t - a.t)
    .map((d) => ({ date: dateOf(d.t), volume: round(d.volume), fee: round(d.fee, 4) }));
  const sum = await lbankGet(FUTURES_TOTAL_PATH, { ...ask, userType: 'SELF', startTime: from, endTime: now }, options);
  // Todo lo numérico que devuelve LBANK, por si trae el descuento aparte.
  const lbank = Object.fromEntries(Object.entries(sum && typeof sum === 'object' ? sum : {}).filter(([, v]) => v !== '' && v !== null && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
  const dayFee = days.reduce((a, d) => a + d.fee, 0);
  const fee = Number.isFinite(lbank.fee) ? lbank.fee : dayFee;
  const paid = Number.isFinite(lbank.payFee) ? lbank.payFee : null;
  return {
    ...base,
    days,
    total: {
      volume: round(Number.isFinite(lbank.turnover) ? lbank.turnover : days.reduce((a, d) => a + d.volume, 0)),
      fee: round(fee, 4),
      paid: paid === null ? null : round(paid, 4),
      discount: paid === null ? null : round(fee - paid, 4),
      share: round(fee * LOOKUP_SHARE, 4),
    },
    lbank,
  };
}
