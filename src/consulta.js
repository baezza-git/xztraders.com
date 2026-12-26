/* ==========================================================================
   Consultar un UID de LBANK desde la administración (GET /api/admin/uid):
   volumen y comisión de futuros día a día desde una fecha, lo que pagó de
   verdad (payFee) y el 10 % de su comisión. Vale para cualquier invitado de
   XZ TRADERS, esté o no registrado en la web. No guarda nada.
   ========================================================================== */

import { LBankError, lbankGet } from './lbank.js';
import { DAY_MS, dayStart, LBANK_OFFSET_MS } from './history.js';
import { parseUid } from './member.js';
import { log } from './log.js';
import { payTime } from './cashback.js';

const USER_INFO_PATH = '/affiliate-api/v2/invite/user/info';
const TRADE_PATH = '/affiliate-api/v2/trade/user';
const FUTURES_TOTAL_PATH = '/affiliate-api/v2/future/tradeTotalNew';
const MONEY_DETAIL_PATH = '/affiliate-api/v2/money/detail/list';
const MOVES_MAX = 100;

// Depósitos de su cuenta (/money/detail/list con subInOutType IN_DEPOSIT, el
// único tipo que acepta LBANK: probados reembolso, comisión, bono, etc., y
// responde «The parameter is invalid»). Los reembolsos no se ven por la API.
async function deposits(ask, from, now, options) {
  try {
    const data = await lbankGet(MONEY_DETAIL_PATH, { ...ask, userType: 'SELF', subInOutType: 'IN_DEPOSIT', startTime: from, endTime: now, start: 0, pageSize: MOVES_MAX }, options);
    const rows = Array.isArray(data) ? data : Array.isArray(data?.resultList) ? data.resultList : [];
    return rows
      .map((d) => ({
        time: Number(d?.createTime) || Number(d?.updateTime) || null,
        amount: round(d?.assetNum, 4),
        asset: String(d?.assetCode || 'USDT').slice(0, 12),
        kind: String(d?.subInOutType || '').slice(0, 40),
        status: String(d?.status || '').slice(0, 30),
      }))
      .sort((a, b) => (b.time || 0) - (a.time || 0));
  } catch (err) {
    if (!(err instanceof LBankError)) throw err;
    log('aviso', 'consulta_depositos_fallo', { error: err.message });
    return null;
  }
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
 *   total: { volume, fee, paid, discount, share }, lbank: { …campos numéricos },
 *   deposits: [{ time, amount, asset, kind, status }] o null si LBANK falló }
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
  if (!invited) return { ...base, days: [], total: null, lbank: {}, deposits: [] };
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
  const deps = await deposits(ask, from, now, options);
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
    deposits: deps,
  };
}

/* ==========================================================================
   «Le devolvió LBANK» (GET /api/admin/uid?uid=…&devuelto=AAAA-MM-DD,…): lo que
   LBANK ingresó a ese socio de tu comisión, día a día, para compararlo con el
   10 % de su comisión. /commission/details/trade_with_deduction de un solo
   día de LBANK: `commission` = lo que RECIBE el socio (ver src/kickback.js).
   Un día se puede mirar cuando LBANK ya lo ha pagado (10:02 de China del día
   siguiente, payTime). Como mucho DEVUELTO_MAX días por consulta, seguidas y
   despacio (LBANK: 5 consultas cada 10 s). Los días cerrados, 10 min en caché.
   ========================================================================== */
const RECEIVED_PATH = '/affiliate-api/v2/commission/details/trade_with_deduction';
export const DEVUELTO_MAX = 5;
const DEVUELTO_PACE_MS = 1_200;
const DEVUELTO_BUDGET_MS = 7_500; // la función de Netlify corta a los 10 s
const DEVUELTO_PAGES = 5;
const DEVUELTO_CACHE_MS = 10 * 60_000;
const devueltoCache = new Map(); // `${uid}:${día}` → { at, value }
export const resetDevuelto = () => devueltoCache.clear();
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const idOf = (r) => String(r?.openId || r?.memberOpenId || r?.numOpenId || '').toUpperCase();

// 'AAAA-MM-DD,…' → días válidos (sin repetir, de los últimos 90), o null.
export function devueltoDays(raw, now) {
  const list = [...new Set(String(raw ?? '').split(',').map((d) => d.trim()).filter(Boolean))];
  if (!list.length || list.length > DEVUELTO_MAX) return null;
  const days = list.map((d) => ({ date: d, start: lookupFrom(d, now) }));
  if (days.some((d) => d.start === null || dateOf(d.start) !== d.date)) return null;
  return days;
}

/**
 * { ok: true, uid, dias: [{ date, estado: 'ok', devuelto, comision } |
 *   { date, estado: 'pendiente' | 'sin_tiempo' | 'error' }] }
 * o { ok: false, code: 'invalid_uid' | 'bad_date' }.
 */
export async function receivedByDay({ uid: raw, dias, now, config, fetchImpl = fetch, sleep = realSleep, clock = Date.now }) {
  const id = parseUid(raw);
  if (!id) return { ok: false, code: 'invalid_uid' };
  const days = devueltoDays(dias, now);
  if (!days) return { ok: false, code: 'bad_date' };
  const uid = (id.openId || id.numOpenId).toUpperCase();
  const options = { apiKey: config.apiKey, secretKey: config.secretKey, baseUrl: config.baseUrl, fetchImpl, timeoutMs: 5_000 };
  const deadline = clock() + DEVUELTO_BUDGET_MS;
  let asked = 0;
  const out = [];
  for (const { date, start } of days) {
    // LBANK lo paga (y lo publica) a las 10:02 de China del día siguiente.
    if (now < payTime(start)) {
      out.push({ date, estado: 'pendiente' });
      continue;
    }
    const hit = devueltoCache.get(`${uid}:${date}`);
    if (hit && now - hit.at < DEVUELTO_CACHE_MS) {
      out.push(hit.value);
      continue;
    }
    if (clock() > deadline) {
      out.push({ date, estado: 'sin_tiempo' });
      continue;
    }
    try {
      let devuelto = 0;
      let comision = 0;
      let found = false;
      for (let page = 0; page < DEVUELTO_PAGES; page++) {
        if (asked++) await sleep(DEVUELTO_PACE_MS);
        const rows = await lbankGet(RECEIVED_PATH, { ...id, startTime: start, endTime: start + DAY_MS - 1, start: page * 100, pageSize: 100 }, options);
        const list = Array.isArray(rows) ? rows : [];
        for (const r of list.filter((x) => idOf(x) === uid)) {
          found = true;
          devuelto += Number(r.commission) || 0;
          comision += Number(r.fee) || 0;
        }
        if (found || list.length < 100 || clock() > deadline) break;
      }
      const value = { date, estado: 'ok', devuelto: round(devuelto, 8), comision: round(comision, 4) };
      devueltoCache.set(`${uid}:${date}`, { at: now, value });
      out.push(value);
    } catch (err) {
      if (!(err instanceof LBankError) && err?.name !== 'TimeoutError' && err?.name !== 'AbortError') throw err;
      log('aviso', 'consulta_devuelto_fallo', { error: String(err.message).slice(0, 120) });
      out.push({ date, estado: 'error' });
    }
  }
  return { ok: true, uid, dias: out };
}
