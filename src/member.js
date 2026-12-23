/* ==========================================================================
   Comprobación de un socio en LBANK:
   1. El UID está registrado con el enlace de afiliado (es del equipo).
   2. Volumen de trading en futuros: total desde el registro (nivel de
      socio), del mes en curso y del mes anterior.
   ========================================================================== */

import { tradingAnalysis } from './analysis.js';
import { cashbackStats } from './cashback.js';
import { DEFAULT_BASE_URL, LBankError, lbankGet } from './lbank.js';
import { summarize, syncHistory, weekStart } from './history.js';
import { MIN_DEPOSIT, tierForVolume } from './tiers.js';
import { retoWeek } from './reto.js';

export { monthStarts } from './history.js';

const USER_INFO_PATH = '/affiliate-api/v2/invite/user/info';
const TRADE_PATH = '/affiliate-api/v2/trade/user';
const NET_DEPOSIT_PATH = '/affiliate-api/v2/money/net/deposit/total';
const MONEY_DETAIL_PATH = '/affiliate-api/v2/money/detail/list';

/*
 * /trade/user devuelve un registro por día: { statsDate, tradeAmt, feeAmt }.
 * Pide `tradeType` y `startTime`/`endTime` (obligatorios, 90 días como
 * máximo). Probado con un socio real: 1 = futuros (comisión 0,06 %), 0 y 2 =
 * sin datos para él, 3 = lo mismo que 1. Solo cuenta el volumen de futuros:
 * LBANK_TRADE_TYPES, por defecto 1. Para sumar otros tipos, sepáralos con
 * comas (ej. "1,2").
 */
const DEFAULT_TRADE_TYPES = ['1'];

/**
 * Acepta el UID con prefijo (LBA32323) o solo numérico.
 * Devuelve los parámetros para LBANK ({ openId } o { numOpenId }) o null.
 */
export function parseUid(raw) {
  const uid = String(raw ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();
  if (/^LBA[0-9A-Z]{3,16}$/.test(uid)) return { openId: uid };
  if (/^\d{5,20}$/.test(uid)) return { numOpenId: uid };
  return null;
}

export function readConfig(env) {
  const tradeTypes = String(env.LBANK_TRADE_TYPES || '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => /^\d+$/.test(t));
  return {
    apiKey: env.LBANK_API_KEY,
    secretKey: env.LBANK_API_SECRET,
    baseUrl: env.LBANK_BASE_URL || DEFAULT_BASE_URL,
    tradeTypes: tradeTypes.length ? tradeTypes : DEFAULT_TRADE_TYPES,
    requireDirect: String(env.REQUIRE_DIRECT_INVITE ?? 'true').toLowerCase() !== 'false',
  };
}

/*
 * Depósito mínimo: para desbloquear el área de socios hay que haber depositado
 * al menos MIN_DEPOSIT USDT (o USDC) en LBANK. LBANK no cuenta igual todos los tipos de
 * depósito, así que basta con cualquiera de estas señales (de la más barata a
 * la más cara):
 * 1. Ya confirmado antes (Blobs).
 * 2. Saldo spot + futuros de user/info (`currencyTotalFeeAmt` +
 *    `contractTotalFeeAmt`, en USDT) de 100 o más: incluye lo recibido por
 *    transferencia interna de LBANK, que la API no cuenta como depósito.
 * 3. `totalDeposit` de /money/net/deposit/total (en USDT, todo desde el
 *    registro, sin restar retiradas) de 100 o más. Se actualiza con retraso.
 * 4. Depósitos de USDT o USDC completados de los últimos días en /money/detail/list,
 *    que están al momento.
 * 3 y 4 cuestan llamadas a LBANK: si no llega, no se vuelven a mirar en
 * DEPOSIT_RECHECK_MS, salvo que user/info diga que ha depositado hoy
 * (`deposit`). Si LBANK falla en ellas, ok es null (sin dato: no se bloquea)
 * en vez de impedir la entrada.
 * Devuelve { ok, amount }: amount es lo depositado que se sabe (USDT) o null.
 */
const RECENT_DEPOSIT_DAYS = 7;
const DEPOSIT_RECHECK_MS = 10 * 60_000;

export function accountBalance(info) {
  const spot = Number(info?.currencyTotalFeeAmt ?? info?.currencyTotalFeeAmtUsdt) || 0;
  const futures = Number(info?.contractTotalFeeAmt) || 0;
  return spot + futures;
}

// Monedas estables que cuentan para el depósito mínimo (1 = 1 USD).
const STABLES = ['USDT', 'USDC'];

// USDT y USDC depositados (completados) en los últimos días.
async function recentDeposits(id, options, now) {
  const list = await lbankGet(
    MONEY_DETAIL_PATH,
    { ...id, userType: 'SELF', subInOutType: 'IN_DEPOSIT', startTime: now - RECENT_DEPOSIT_DAYS * 86_400_000, endTime: now, start: 0, pageSize: 100 },
    options
  );
  return (Array.isArray(list) ? list : [])
    .filter((d) => String(d?.status).toLowerCase() === 'completed' && STABLES.includes(String(d?.assetCode || 'USDT').toUpperCase()))
    .reduce((sum, d) => sum + (Number(d?.assetNum) || 0), 0);
}

const roundUsdt = (n) => Math.round(n * 100) / 100;

async function depositStatus({ id, uid, info, options, store, now }) {
  const key = `v2/deposit/${uid}`;
  const saved = store ? await store.get(key) : null;
  if (saved?.ok) return { ok: true, amount: saved.amount ?? null };
  const save = async (ok, amount) => {
    if (store) await store.set(key, { ok, amount, at: now });
    return { ok, amount };
  };
  if (accountBalance(info) >= MIN_DEPOSIT) return save(true, null);
  const depositedToday = info.deposit === true || info.deposit === 'true';
  if (saved && !depositedToday && now - (Number(saved.at) || 0) < DEPOSIT_RECHECK_MS) return { ok: false, amount: saved.amount ?? 0 };
  try {
    const total = Number((await lbankGet(NET_DEPOSIT_PATH, id, options))?.totalDeposit) || 0;
    if (total >= MIN_DEPOSIT) return save(true, roundUsdt(total));
    // El total llega con retraso: lo de estos días puede no estar aún.
    const amount = roundUsdt(Math.max(total, await recentDeposits(id, options, now)));
    return save(amount >= MIN_DEPOSIT, amount);
  } catch (err) {
    if (!(err instanceof LBankError)) throw err;
    console.warn(`Depósito sin comprobar: ${err.message}`);
    return { ok: null, amount: saved?.amount ?? null };
  }
}

/**
 * Devuelve { ok: true, stats } o { ok: false, code } con code:
 * not_registered | not_direct.
 * stats: { since, deposit, deposited, lifetime, month, previousMonth, monthDays,
 *          monthStart, complete, tierId } (volúmenes en USDT).
 * `deposit`: { ok, amount } (ver depositStatus); `deposited` = deposit.ok
 * (true, false o null si no se pudo saber).
 * Los errores de red o de LBANK se lanzan como LBankError.
 */
export async function checkMember(id, config, fetchImpl = fetch, now = Date.now(), store = null) {
  const options = {
    apiKey: config.apiKey,
    secretKey: config.secretKey,
    baseUrl: config.baseUrl,
    fetchImpl,
  };

  const info = await lbankGet(USER_INFO_PATH, id, options);
  if (!info || info.inviteResult !== true) return { ok: false, code: 'not_registered' };
  if (config.requireDirect && info.directInvitation !== true) return { ok: false, code: 'not_direct' };

  const uid = info.openId || id.openId || id.numOpenId;
  // Sin fecha de registro, solo los últimos 90 días.
  const since = Number(info.createTime) || now - 89 * 86_400_000;

  // Llamadas seguidas y no en paralelo: LBANK permite 5 cada 10 s.
  const days = {};
  const fees = {};
  let complete = true;
  for (const tradeType of config.tradeTypes) {
    const history = await syncHistory({
      uid,
      since,
      now,
      store,
      tradeKey: tradeType,
      fetchDays: async (startTime, endTime) => {
        const list = await lbankGet(TRADE_PATH, { ...id, tradeType, startTime, endTime }, options);
        return Array.isArray(list) ? list : [];
      },
    });
    for (const [date, amount] of Object.entries(history.days)) days[date] = (days[date] || 0) + amount;
    for (const [date, fee] of Object.entries(history.fees)) fees[date] = (fees[date] || 0) + fee;
    complete &&= history.complete;
  }

  const totals = summarize(days, now);
  const deposit = await depositStatus({ id, uid, info, options, store, now });
  // Reto semanal «7 días» (src/reto.js): cómo va esta semana, día a día.
  const { estados, hechos } = retoWeek(days, weekStart(now), now);
  return { ok: true, stats: { since, deposit, deposited: deposit.ok, ...totals, complete, tierId: tierForVolume(totals.lifetime).id, reto: { semana: weekStart(now), estados, hechos }, cashback: cashbackStats(days, fees, now), analysis: tradingAnalysis(days, fees, now) } };
}
