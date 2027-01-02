/* ==========================================================================
   Dinero de los socios para el informe diario (lo pidió el dueño el
   29-12-2026: «si ha habido algún depósito grande, o han retirado…»).

   Lo hace informe-job.mjs cada mañana, antes de mandar el informe:
   - Depósitos de ayer (día de Madrid) de cada socio: LBANK
     /money/detail/list (IN_DEPOSIT) y BingX depositDetailList.
   - Saldo de ahora (LBANK user/info: spot + futuros; BingX balanceVolume) y
     el del informe anterior (v1/informe/saldos en el almacén del volumen).
   - Resultado estimado de cada socio (el dueño quiere ver quién pierde dinero
     operando y las liquidaciones de SUS socios): LBANK y BingX NO dan por la
     API ni las ganancias y pérdidas, ni las liquidaciones, ni las retiradas.
     Se estima: saldo de ahora − saldo anterior − lo depositado entre medias.
     Si operó: pérdida o ganancia estimada (perder la mitad o más de golpe:
     «posible liquidación»). Si no operó y el saldo bajó: posible retirada.
   Solo socios confirmados que ya son referidos (sin fase «uid») y sin la
   cuenta master. LBANK deja 5 consultas cada 10 s: una cada paceMs, con un
   reintento a los 10 s y un tope de tiempo; lo que falle, se cuenta.
   ========================================================================== */

import { lbankGet } from './lbank.js';
import { parseUid, readConfig, accountBalance } from './member.js';
import { bingxConfig, bingxGet, hasBingx, parseBingxUid } from './bingx.js';
import { madridDay } from './estadisticas.js';
import { log } from './log.js';

const DAY = 86_400_000;
const USER_INFO_PATH = '/affiliate-api/v2/invite/user/info';
const MONEY_DETAIL_PATH = '/affiliate-api/v2/money/detail/list';
const BX_RELATION_PATH = '/openApi/agent/v1/account/inviteRelationCheck';
const BX_DEPOSIT_PATH = '/openApi/agent/v1/asset/depositDetailList';
export const SALDOS_KEY = 'v1/informe/saldos';
export const MONEY = {
  bigDeposit: 1000, // USDT: «depósito grande»
  minResult: 1, // USDT: menos que esto es ruido (redondeos)
  liquidationShare: 0.5, // perder la mitad del saldo o más en un día: «posible liquidación»
  minWithdrawal: 20, // USDT: bajada sin operar para decir «posible retirada»
  paceMs: 2_500,
  bxPaceMs: 300,
  retryMs: 10_000,
  budgetMs: 5 * 60_000,
};
const STABLES = ['USDT', 'USDC'];
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Inicio (ms) del día de Madrid 'AAAA-MM-DD'.
export function madridStart(day) {
  let t = Date.parse(`${day}T00:00:00Z`) - 3 * 3_600_000;
  while (madridDay(t) !== day) t += 15 * 60_000;
  return t;
}
// El día del informe (ayer en Madrid) en ms: [desde, hasta).
export function dayBounds(day) {
  const desde = madridStart(day);
  const next = madridDay(desde + 26 * 3_600_000);
  return { desde, hasta: madridStart(next) };
}

// Los socios que se miran: confirmados, referidos, sin master, uno por UID.
export function moneyAccounts(list) {
  const seen = new Set();
  const out = [];
  for (const a of list || []) {
    if (!a?.verified || a.master || a.mail_stage === 'uid') continue;
    if (a.exchange === 'bingx') {
      const uid = parseBingxUid(a.uid);
      if (!uid || seen.has(`bx:${uid}`)) continue;
      seen.add(`bx:${uid}`);
      out.push({ ...a, exchange: 'bingx', key: uid });
    } else {
      const id = parseUid(a.uid);
      if (!id) continue;
      const key = id.openId || id.numOpenId;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...a, exchange: 'lbank', key, ask: id });
    }
  }
  return out;
}

/**
 * { depositos: [{ id, email, alias, telegram, exchange, uid, amount, asset, time, grande }] (los de ayer),
 *   saldos: [{ id, email, alias, exchange, uid, antes, ahora, cambio, depositado }] (todos los
 *   que se leyeron; depositado: USDT/USDC desde el saldo anterior), total: { ahora, antes },
 *   desdeSaldos, socios, leidos, fallos, sinTiempo, ok }
 */
export async function memberMoney({ env, accounts, store, day, now = Date.now(), fetchImpl = fetch, sleep = (t) => new Promise((r) => setTimeout(r, t)), clock = Date.now, budgetMs = MONEY.budgetMs }) {
  const list = moneyAccounts(accounts);
  const { desde, hasta } = dayBounds(day);
  const lb = readConfig(env);
  const lbOk = Boolean(lb.apiKey && lb.secretKey);
  const lbOpts = { apiKey: lb.apiKey, secretKey: lb.secretKey, baseUrl: lb.baseUrl, fetchImpl, timeoutMs: 8_000 };
  const bx = hasBingx(env) ? { ...bingxConfig(env), fetchImpl } : null;
  let prev = null;
  try {
    prev = store ? await store.get(SALDOS_KEY) : null;
  } catch (err) {
    log('aviso', 'dinero_saldos_sin_leer', { error: err.message });
  }
  const before = prev?.saldos && typeof prev.saldos === 'object' ? prev.saldos : {};
  // Depósitos desde el saldo anterior (para el resultado) y los de ayer (para la lista).
  const prevAt = Number(prev?.at) || 0;
  const from = prevAt && prevAt < desde ? Math.max(prevAt, now - 7 * DAY) : desde;
  const deadline = clock() + budgetMs;
  let first = true;
  const lbank = async (path, params) => {
    if (!first) await sleep(MONEY.paceMs);
    first = false;
    try {
      return await lbankGet(path, params, lbOpts);
    } catch (err) {
      if (clock() + MONEY.retryMs > deadline) throw err;
      await sleep(MONEY.retryMs);
      return lbankGet(path, params, lbOpts);
    }
  };
  // La firma de BingX lleva la hora de AHORA (no la del principio): leer a
  // todos tarda minutos y BingX rechaza una hora de hace más de unos segundos
  // («Invalid or expired timestamp»: pasó el 30-12-2026 con todos los de BingX).
  const bingx = async (path, params) => {
    await sleep(MONEY.bxPaceMs);
    return bingxGet(path, params, { ...bx, now: Date.now() });
  };
  const depositos = [];
  const saldos = [];
  const nowSaldos = {};
  let fallos = 0;
  let fuera = 0;
  let sinTiempo = 0;
  for (const a of list) {
    if ((a.exchange === 'lbank' && !lbOk) || (a.exchange === 'bingx' && !bx)) continue;
    if (clock() > deadline) {
      sinTiempo += 1;
      continue;
    }
    const who = { id: a.id, email: a.email, alias: a.alias || null, telegram: a.telegram || null, exchange: a.exchange, uid: a.uid };
    try {
      let ahora;
      let deps;
      if (a.exchange === 'lbank') {
        const info = await lbank(USER_INFO_PATH, a.ask);
        ahora = accountBalance(info);
        const rows = await lbank(MONEY_DETAIL_PATH, { ...a.ask, userType: 'SELF', subInOutType: 'IN_DEPOSIT', startTime: from, endTime: now, start: 0, pageSize: 100 });
        deps = (Array.isArray(rows) ? rows : Array.isArray(rows?.resultList) ? rows.resultList : [])
          .filter((d) => !d?.status || String(d.status).toLowerCase() === 'completed')
          .map((d) => ({ amount: Number(d?.assetNum) || 0, asset: String(d?.assetCode || 'USDT').toUpperCase().slice(0, 12), time: Number(d?.createTime) || Number(d?.updateTime) || null }));
      } else {
        const rel = await bingx(BX_RELATION_PATH, { uid: a.key });
        if (rel?.inviteResult === false) {
          fuera += 1;
          log('info', 'dinero_socio_fuera', { exchange: a.exchange });
          continue;
        }
        ahora = Number(rel?.balanceVolume) || 0;
        const data = await bingx(BX_DEPOSIT_PATH, { uid: a.key, bizType: 1, startTime: from, endTime: now, pageIndex: 1, pageSize: 100 });
        deps = (data?.list || []).map((d) => ({ amount: Number(d?.currencyAmountVolume) || 0, asset: String(d?.currencyName || 'USDT').toUpperCase().slice(0, 12), time: Number(d?.bizTime) || null }));
      }
      let depositado = 0;
      for (const d of deps) {
        if (!(d.amount > 0)) continue;
        if (prevAt && (!d.time || d.time >= prevAt) && STABLES.includes(d.asset)) depositado += d.amount;
        if (d.time && (d.time < desde || d.time >= hasta)) continue;
        depositos.push({ ...who, amount: round2(d.amount), asset: d.asset, time: d.time, grande: STABLES.includes(d.asset) && d.amount >= MONEY.bigDeposit });
      }
      ahora = round2(ahora);
      nowSaldos[a.id] = ahora;
      const antes = Object.hasOwn(before, a.id) ? round2(before[a.id]) : null;
      saldos.push({ ...who, antes, ahora, cambio: antes == null ? null : round2(ahora - antes), depositado: round2(depositado) });
    } catch (err) {
      // No es referido tuyo: no es un fallo, no hay nada suyo que leer.
      if (a.exchange === 'bingx' && /neither your direct nor indirect referee/i.test(err?.message)) {
        fuera += 1;
        log('info', 'dinero_socio_fuera', { exchange: a.exchange });
        continue;
      }
      fallos += 1;
      log('aviso', 'dinero_socio_fallo', { exchange: a.exchange, error: String(err?.message || err).slice(0, 200) });
    }
  }
  // Se guarda lo leído; los que fallaron se quedan con su saldo anterior.
  if (store && saldos.length) {
    try {
      await store.set(SALDOS_KEY, { at: now, saldos: { ...before, ...nowSaldos } });
    } catch (err) {
      log('aviso', 'dinero_saldos_sin_guardar', { error: err.message });
    }
  }
  const compared = saldos.filter((s) => s.antes != null);
  depositos.sort((x, y) => Number(y.grande) - Number(x.grande) || y.amount - x.amount);
  log(fallos || sinTiempo ? 'aviso' : 'info', 'dinero_socios', { socios: list.length, leidos: saldos.length, depositos: depositos.length, grandes: depositos.filter((d) => d.grande).length, fuera_del_equipo: fuera, fallos, sin_tiempo: sinTiempo });
  return {
    ok: saldos.length > 0 || list.length === 0,
    socios: list.length,
    leidos: saldos.length,
    fallos,
    sinTiempo,
    depositos,
    saldos,
    desdeSaldos: Number(prev?.at) || null,
    total: { ahora: round2(saldos.reduce((n, s) => n + s.ahora, 0)), antes: compared.length ? round2(compared.reduce((n, s) => n + s.antes, 0)) : null, ahoraComparable: round2(compared.reduce((n, s) => n + s.ahora, 0)) },
  };
}

/**
 * Resultado estimado de cada socio desde el informe anterior (no lo da ningún
 * exchange): saldo de ahora − saldo anterior − depositado. `operaron`: Set de
 * los id que operaron (volumen de futuros ayer u hoy), o null si no se sabe:
 * entonces toda bajada va a «perdidas» con `incierto` (pérdida o retirada).
 * { perdidas: [...{ resultado, liquidacion }], ganancias: [...], retiradas: [...] }
 */
export function estimateResults(money, operaron) {
  const out = { perdidas: [], ganancias: [], retiradas: [] };
  for (const s of money?.saldos || []) {
    if (s.antes == null) continue;
    const resultado = round2(s.ahora - s.antes - (s.depositado || 0));
    const base = s.antes + (s.depositado || 0);
    if (!operaron || operaron.has(s.id)) {
      if (resultado <= -MONEY.minResult) out.perdidas.push({ ...s, resultado, liquidacion: base > 0 && -resultado >= base * MONEY.liquidationShare, ...(operaron ? {} : { incierto: true }) });
      else if (resultado >= MONEY.minResult) out.ganancias.push({ ...s, resultado });
    } else if (resultado <= -MONEY.minWithdrawal) {
      out.retiradas.push({ ...s, resultado });
    }
  }
  out.perdidas.sort((x, y) => x.resultado - y.resultado);
  out.ganancias.sort((x, y) => y.resultado - x.resultado);
  out.retiradas.sort((x, y) => x.resultado - y.resultado);
  return out;
}

/* ---------- Liquidaciones por día y del mes (lo pidió el dueño el 29-12-2026)
   Cada informe guarda el resumen estimado de su día en v1/informe/liquidaciones
   ({ dias: { 'AAAA-MM-DD': { liquidaciones, liquidado, perdidas, perdido, ganancias, ganado } } }).
   Si el informe se repite el mismo día, se sobrescribe (no cuenta dos veces).
   Se guardan los últimos 100 días. */
export const LIQ_KEY = 'v1/informe/liquidaciones';
const KEEP_DAYS = 100;

export function daySummary(res) {
  const liq = res.perdidas.filter((p) => p.liquidacion);
  const sum = (list) => round2(Math.abs(list.reduce((n, x) => n + x.resultado, 0)));
  return { liquidaciones: liq.length, liquidado: sum(liq), perdidas: res.perdidas.length, perdido: sum(res.perdidas), ganancias: res.ganancias.length, ganado: sum(res.ganancias) };
}

// Guarda el día (si hay resumen) y devuelve los días del mes de `day` y su suma.
// { mes: 'AAAA-MM', dias: [{ day, ...resumen }] (del 1 en adelante), total: { liquidaciones, liquidado, perdidas, perdido, ganancias, ganado } }
export async function monthLiquidations({ store, day, resumen = null }) {
  const saved = (await store.get(LIQ_KEY)) || {};
  const dias = saved.dias && typeof saved.dias === 'object' ? { ...saved.dias } : {};
  if (resumen) {
    dias[day] = resumen;
    const oldest = new Date(Date.parse(`${day}T12:00:00Z`) - KEEP_DAYS * DAY).toISOString().slice(0, 10);
    for (const d of Object.keys(dias)) if (d < oldest) delete dias[d];
    await store.set(LIQ_KEY, { dias });
  }
  const mes = day.slice(0, 7);
  const list = Object.keys(dias).filter((d) => d.startsWith(mes) && d <= day).sort().map((d) => ({ day: d, ...dias[d] }));
  const total = { liquidaciones: 0, liquidado: 0, perdidas: 0, perdido: 0, ganancias: 0, ganado: 0 };
  for (const d of list) for (const k of Object.keys(total)) total[k] = round2(total[k] + (Number(d[k]) || 0));
  return { mes, dias: list, total };
}
