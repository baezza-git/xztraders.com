/* ==========================================================================
   Datos de afiliado en directo para el panel de admin
   (GET /api/admin/exchange, sección Estadísticas).

   LBANK (documento de afiliados V2.9), con la clave de afiliado del dueño:
   - /userInfo/apiKeyToUid: el UID del dueño de la clave (se guarda 24 h).
   - /invite/user/team/list (sin fechas, por páginas de 100): todo el equipo.
     createTime es la fecha de registro de la cuenta en LBANK → registros de
     hoy, 7 y 30 días (en hora de España, como el resto del panel). También
     directInvitation, kycStatus, deposit y transaction.
   - /trade/user/team y /trade/user (futuros, tradeType 1): volumen y
     comisiones de trading del equipo por día, hasta ayer (T-1). El de equipo
     incluye al dueño, así que se le resta lo suyo.
   - /future/tradeTotalNew (userType ALL y SELF): lo mismo de hoy, por horas
     cerradas (no es al segundo).
   - /commission/stats/symbol/list (tradeType 10: spot y futuros): la comisión
     que ha cobrado el dueño cada día, en USDT, hasta ayer.
   - /commission/unsettled (futuros): la comisión que LBANK aún no ha pagado
     (registros de los 2 últimos días; paga al día siguiente).
   BingX: /reward/commissionDataList sin UID → volumen de futuros de todos los
   invitados por día; /account/inviteAccountList (páginas de 200) → todos los
   invitados con registerDateTime (ms), kycResult, deposit y trade: registros.

   Los días del exchange son los de LBANK y BingX (hora de China, UTC+8).
   Solo lee. Cada parte que falla va a `errores` y no tumba las demás.
   Todo se guarda 3 minutos (y el equipo 10) para no gastar el límite de
   LBANK, que comparte con las entradas de los socios.
   ========================================================================== */

import { log } from './log.js';
import { lbankGet } from './lbank.js';
import { parseUid, readConfig } from './member.js';
import { bingxConfig, bingxGet, hasBingx } from './bingx.js';
import { DAY_MS, LBANK_OFFSET_MS, dayStart } from './history.js';
import { madridDay } from './estadisticas.js';

export const EX_DAYS = 14;
export const EX_CACHE_MS = 3 * 60_000;
const TEAM_CACHE_MS = 10 * 60_000;
const OWNER_CACHE_MS = 24 * 3_600_000;
const TEAM_PAGES = 30; // hasta 3.000 personas
const LIST_MAX = 50;
const PACE_MS = 250;
const BUDGET_MS = 8_000; // la función de Netlify corta a los 10 s

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const money = (n) => Math.round(n * 100) / 100;
const errText = (err) => String(err?.message || err).slice(0, 160);
const STABLE = /^(usdt|usdc)$/i;

// Fecha (AAAA-MM-DD) del día de LBANK que contiene `ms`.
export const exchangeDay = (ms) => new Date(dayStart(ms) + LBANK_OFFSET_MS).toISOString().slice(0, 10);

const state = { owner: null, ownerAt: 0, team: null, teamAt: 0, bxTeam: null, bxTeamAt: 0, result: null, at: 0, pending: null };
export function resetAfiliados() {
  Object.assign(state, { owner: null, ownerAt: 0, team: null, teamAt: 0, bxTeam: null, bxTeamAt: 0, result: null, at: 0, pending: null });
}

// El dueño de la clave (24 h) y el equipo (10 min), compartidos con src/kickback.js.
export async function cachedOwner(get, cfg, now) {
  if (state.owner && now - state.ownerAt < OWNER_CACHE_MS) return state.owner;
  const owner = parseUid((await get('/affiliate-api/v2/userInfo/apiKeyToUid', { apiKey: cfg.apiKey }))?.openId);
  if (owner) {
    state.owner = owner;
    state.ownerAt = now;
  }
  return owner;
}

export async function cachedTeam(get, now) {
  if (state.team && now - state.teamAt < TEAM_CACHE_MS) return { members: state.team, more: false };
  const members = [];
  let more = false;
  for (let p = 0; p < TEAM_PAGES; p++) {
    const page = await get('/affiliate-api/v2/invite/user/team/list', { start: p * 100, pageSize: 100 });
    const list = Array.isArray(page) ? page : [];
    members.push(...list);
    more = list.length === 100 && p === TEAM_PAGES - 1;
    if (list.length < 100) break;
  }
  state.team = members;
  state.teamAt = now;
  return { members, more };
}

// Invitados de BingX (10 min de caché), compartidos con src/revenue.js.
export async function cachedBingxTeam(env, { fetchImpl, now, sleep, clock, deadline }) {
  if (state.bxTeam && now - state.bxTeamAt < TEAM_CACHE_MS) return state.bxTeam;
  const list = [];
  let lastUid;
  for (let page = 1; page <= 10; page++) {
    if (clock() > deadline) throw new Error('sin tiempo');
    await sleep(PACE_MS);
    const params = { pageIndex: page, pageSize: 200, ...(lastUid ? { lastUid } : {}) };
    const data = await bingxGet('/openApi/agent/v1/account/inviteAccountList', params, { ...bingxConfig(env), fetchImpl, now: clock() });
    const items = Array.isArray(data?.list) ? data.list : [];
    list.push(...items);
    if (items.length < 200) break;
    lastUid = items.at(-1)?.uid;
  }
  state.bxTeam = list;
  state.bxTeamAt = now;
  return list;
}

// Registros de un exchange: totales, por día (hora de España) y las listas de hoy y ayer.
// people: [{ uid, at, directo, kyc, deposito, opero }]
export function registrations(people, all, exchange, now) {
  const web = new Set(all.filter((a) => a.exchange === exchange && a.uid).map((a) => String(a.uid).toUpperCase()));
  const today = madridDay(now);
  const yesterday = madridDay(now - DAY_MS);
  const perDay = {};
  for (const m of people) if (m.at) perDay[madridDay(m.at)] = (perDay[madridDay(m.at)] || 0) + 1;
  const withWeb = (m) => ({ ...m, web: web.has(m.uid) });
  const newest = (dia) => people.filter((m) => m.at && madridDay(m.at) === dia).sort((a, b) => b.at - a.at).slice(0, LIST_MAX).map(withWeb);
  return {
    equipo: {
      total: people.length,
      directos: people.filter((m) => m.directo).length,
      kyc: people.filter((m) => m.kyc).length,
      conDeposito: people.filter((m) => m.deposito).length,
      operaron: people.filter((m) => m.opero).length,
      enLaWeb: people.filter((m) => web.has(m.uid)).length,
      hoy: perDay[today] || 0,
      ayer: perDay[yesterday] || 0,
      nuevos7: people.filter((m) => m.at >= now - 7 * DAY_MS).length,
      nuevos30: people.filter((m) => m.at >= now - 30 * DAY_MS).length,
    },
    registros: Array.from({ length: EX_DAYS }, (_, i) => madridDay(now - (EX_DAYS - 1 - i) * DAY_MS)).map((dia) => ({ dia, n: perDay[dia] || 0 })),
    registrosHoy: newest(today),
    registrosAyer: newest(yesterday),
  };
}

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function exchangeStats({ env, accounts, fetchImpl = fetch, now = Date.now(), sleep = realSleep, clock = Date.now, fresh = false }) {
  if (!fresh && state.result && now - state.at < EX_CACHE_MS) return state.result;
  if (state.pending) return state.pending;
  state.pending = (async () => {
    const all = accounts
      ? await accounts.all().catch((err) => {
          log('aviso', 'afiliados_cuentas_sin_leer', { error: err.message });
          return [];
        })
      : [];
    const deadline = clock() + BUDGET_MS;
    const [lbank, bingx] = await Promise.all([lbankPart({ env, all, fetchImpl, now, sleep, clock, deadline }), bingxPart({ env, all, fetchImpl, now, sleep, clock, deadline })]);
    const result = { actualizado: now, dia: exchangeDay(now), lbank, bingx };
    // Los fallos de cada parte se juntan en «errores» (se ven en la administración) y aquí van al registro.
    const errores = [...(lbank.errores || []).map((e) => `LBANK ${e}`), ...(bingx.errores || []).map((e) => `BingX ${e}`)];
    if (errores.length) log('aviso', 'afiliados_errores', { errores });
    state.result = result;
    state.at = now;
    return result;
  })();
  try {
    return await state.pending;
  } finally {
    state.pending = null;
  }
}

// Últimos EX_DAYS días de LBANK, del más antiguo a hoy.
function lastDays(now) {
  const today = dayStart(now);
  return Array.from({ length: EX_DAYS }, (_, i) => exchangeDay(today - (EX_DAYS - 1 - i) * DAY_MS));
}

async function lbankPart({ env, all, fetchImpl, now, sleep, clock, deadline }) {
  const cfg = readConfig(env);
  if (!cfg.apiKey || !cfg.secretKey) return { configurado: false };
  const out = { configurado: true, errores: [] };
  const get = async (path, params) => {
    if (clock() > deadline) throw new Error('sin tiempo (se reintenta en la siguiente actualización)');
    await sleep(PACE_MS);
    return lbankGet(path, params, { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 6_000 });
  };
  const part = async (name, fn) => {
    try {
      await fn();
    } catch (err) {
      // sin log: se registran juntos en exchangeStats (afiliados_errores)
      out.errores.push(`${name}: ${errText(err)}`);
    }
  };

  let owner;
  try {
    owner = await cachedOwner(get, cfg, now);
  } catch (err) {
    // sin log: se registran juntos en exchangeStats (afiliados_errores)
    out.errores.push(`dueño de la clave: ${errText(err)}`);
    return out;
  }
  if (!owner) {
    out.errores.push('dueño de la clave: LBANK no lo dice');
    return out;
  }
  const ownerId = String(owner.openId || owner.numOpenId);
  const days = lastDays(now);
  const from = dayStart(now) - (EX_DAYS - 1) * DAY_MS;

  // Equipo y registros.
  await part('equipo', async () => {
    const { members, more } = await cachedTeam(get, now);
    const people = members
      .map((m) => ({ uid: String(m?.openId || m?.numOpenId || '').toUpperCase(), at: num(m?.createTime) || null, directo: Boolean(m.directInvitation), kyc: Number(m.kycStatus) === 1, deposito: Boolean(m.deposit), opero: Boolean(m.transaction) }))
      .filter((m) => m.uid && m.uid !== ownerId.toUpperCase());
    Object.assign(out, registrations(people, all, 'lbank', now));
    out.equipo.incompleto = more;
  });

  // Volumen y comisiones de trading por día (hasta ayer), sin el dueño.
  const series = Object.fromEntries(days.map((d) => [d, { dia: d, vol: 0, fee: 0, tuVol: 0, comision: null }]));
  await part('volumen', async () => {
    const team = await get('/affiliate-api/v2/trade/user/team', { ...owner, tradeType: '1', startTime: from, endTime: now });
    const self = await get('/affiliate-api/v2/trade/user', { ...owner, tradeType: '1', startTime: from, endTime: now });
    for (const r of Array.isArray(team) ? team : []) {
      const d = series[exchangeDay(num(r.statsDate))];
      if (d) {
        d.vol += num(r.tradeAmt);
        d.fee += num(r.feeAmt);
      }
    }
    for (const r of Array.isArray(self) ? self : []) {
      const d = series[exchangeDay(num(r.statsDate))];
      if (d) {
        d.tuVol += num(r.tradeAmt);
        d.vol -= num(r.tradeAmt);
        d.fee -= num(r.feeAmt);
      }
    }
    out.volumenOk = true;
  });

  // Hoy (horas cerradas).
  await part('hoy', async () => {
    const range = { startTime: dayStart(now), endTime: now };
    const teamAll = await get('/affiliate-api/v2/future/tradeTotalNew', { ...owner, userType: 'ALL', ...range });
    const self = await get('/affiliate-api/v2/future/tradeTotalNew', { ...owner, userType: 'SELF', ...range });
    const d = series[exchangeDay(now)];
    d.vol = Math.max(0, num(teamAll?.turnover) - num(self?.turnover));
    d.fee = Math.max(0, num(teamAll?.fee) - num(self?.fee));
    d.tuVol = num(self?.turnover);
    out.hoyOk = true;
  });

  // Tu comisión cobrada por día (hasta ayer), 30 días.
  await part('comisión', async () => {
    const start = dayStart(now) - 30 * DAY_MS;
    const list = await get('/affiliate-api/v2/commission/stats/symbol/list', { ...owner, tradeType: '10', startTime: start, endTime: now, start: 0, pageSize: 100 });
    const perDay = {};
    for (const r of Array.isArray(list) ? list : []) {
      let usdt = num(r.usdtAmount);
      if (!usdt && STABLE.test(String(r.coinSymbol || ''))) usdt = num(r.amount);
      const dia = exchangeDay(num(r.statsDate));
      perDay[dia] = (perDay[dia] || 0) + usdt;
    }
    for (const [dia, v] of Object.entries(perDay)) if (series[dia]) series[dia].comision = money(v);
    const sumFrom = (d) => money(Object.entries(perDay).filter(([dia]) => dia >= exchangeDay(dayStart(now) - d * DAY_MS)).reduce((s, [, v]) => s + v, 0));
    out.comision = { ayer: money(perDay[exchangeDay(dayStart(now) - DAY_MS)] || 0), d7: sumFrom(7), d30: sumFrom(30) };
  });

  // Comisión aún sin pagar (futuros).
  await part('pendiente', async () => {
    let total = 0;
    for (let p = 0; p < 5; p++) {
      const page = await get('/affiliate-api/v2/commission/unsettled', { tradeType: '1', start: p * 100, pageSize: 100 });
      const list = Array.isArray(page) ? page : [];
      for (const r of list) if (STABLE.test(String(r.coin || 'usdt'))) total += num(r.returnCommission);
      if (list.length < 100) break;
    }
    out.pendiente = money(total);
  });

  out.dias = Object.values(series).map((d) => ({ ...d, vol: money(Math.max(0, d.vol)), fee: money(Math.max(0, d.fee)), tuVol: money(d.tuVol) }));
  return out;
}

async function bingxPart({ env, all, fetchImpl, now, sleep, clock, deadline }) {
  if (!hasBingx(env)) return { configurado: false };
  const out = { configurado: true, errores: [] };
  // Volumen e invitados a la vez: en fila, el volumen gastaba los 8 s y los
  // registros salían siempre «sin tiempo».
  const volumen = async () => {
    const opts = bingxConfig(env);
    const vol = Object.fromEntries(lastDays(now).map((d) => [d, 0]));
    const active = new Set();
    for (let page = 1; page <= 10; page++) {
      if (clock() > deadline) throw new Error('sin tiempo');
      await sleep(PACE_MS);
      const data = await bingxGet('/openApi/agent/v1/reward/commissionDataList', { startTime: dayStart(now) - (EX_DAYS - 1) * DAY_MS, endTime: now, pageIndex: page, pageSize: 100 }, { ...opts, fetchImpl, now: clock() });
      const list = Array.isArray(data?.list) ? data.list : [];
      for (const r of list) {
        const dia = exchangeDay(num(r.commissionTime));
        const v = num(r.swapTradingVolume);
        if (dia in vol) vol[dia] += v;
        if (v > 0 && r.uid != null) active.add(String(r.uid));
      }
      if (list.length < 100) break;
    }
    out.dias = Object.entries(vol).map(([dia, v]) => ({ dia, vol: money(v) }));
    out.operan = active.size;
  };
  // Invitados (todos, sin fechas; 10 minutos de caché): registros como en LBANK.
  const invitados = async () => {
    const list = await cachedBingxTeam(env, { fetchImpl, now, sleep, clock, deadline });
    const people = list
      .map((m) => ({ uid: String(m?.uid ?? ''), at: num(m?.registerDateTime) || null, directo: Boolean(m?.directInvitation), kyc: Boolean(m?.kycResult), deposito: Boolean(m?.deposit), opero: Boolean(m?.trade) }))
      .filter((m) => m.uid);
    Object.assign(out, registrations(people, all, 'bingx', now));
  };
  const parte = (nombre, fn) => fn().catch((err) => {
    // sin log: se registran juntos en exchangeStats (afiliados_errores)
    out.errores.push(`${nombre}: ${errText(err)}`);
  });
  await Promise.all([parte('volumen', volumen), parte('registros', invitados)]);
  return out;
}
