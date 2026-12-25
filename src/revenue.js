/* Revenue (administración, GET /api/admin/revenue?periodo=hoy|1|7|mes|30): volumen y
   comisión de tus invitados DIRECTOS en LBANK y BingX (sin los de tus
   subafiliados ni tus propias operaciones), y la suma de los dos, en USDT.
   Días cerrados: de hace N días (o del día 1 del mes) hasta ayer (días de
   LBANK, hora de China). «Hoy»: LBANK, la comisión aún sin pagar de cada
   directo (/commission/unsettled); BingX, sus filas de hoy si ya las da.

   LBANK (doc. Affiliate API V2.9):
   - Directos: /invite/user/team/list con directInvitation (src/afiliados.js).
   - Volumen: /commission/details/trade_with_deduction sin UID (todo el
     equipo, por usuario; máx. 30 días; hasta ayer): turnover de los directos.
   - Comisión: /commission/details/trade (tradeType 1, por usuario): la
     comisión que generan las operaciones de cada directo, en USDT/USDC.
   - Para comparar: /commission/stats/symbol/list del dueño = todo lo que te
     ha pagado LBANK en esos días (con subafiliados).
   BingX: /reward/commissionDataList por invitado y día (ventanas de 7 días)
   y solo los UID con directInvitation de /account/inviteAccountList:
   tradingVolume (o swapTradingVolume) y commissionVolume (o
   swapCommissionVolume).
   Se guarda 10 minutos por periodo (son datos del día anterior). */
import { lbankGet } from './lbank.js';
import { readConfig } from './member.js';
import { bingxConfig, bingxGet, hasBingx } from './bingx.js';
import { DAY_MS, dayStart } from './history.js';
import { cachedBingxTeam, cachedOwner, cachedTeam } from './afiliados.js';

const CACHE_MS = 10 * 60_000;
const PACE_MS = 250;
const BUDGET_MS = 8_000; // la función de Netlify corta a los 10 s
const PAGES = 10;
const STABLE = /^(usdt|usdc)$/i;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const money = (n) => Math.round(n * 100) / 100;
const errText = (err) => String(err?.message || err).slice(0, 160);
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const has = (r, k) => r && r[k] != null && r[k] !== '';

const cache = new Map();
export function resetRevenue() {
  cache.clear();
}

// Periodos: hoy (lo que aún no han pagado), ayer (1), 7, 30 días y este mes
// (del día 1 hasta ayer, más hoy aparte). Días de LBANK (hora de China).
export const REVENUE_PERIODS = ['hoy', '1', '7', 'mes', '30'];
const HOY_CACHE_MS = 2 * 60_000;

export function revenueRange(periodo, now) {
  const today = dayStart(now);
  if (periodo === 'hoy') return { desde: today, hasta: now };
  if (periodo === 'mes') {
    const d = new Date(today + 8 * 3_600_000);
    return { desde: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 8 * 3_600_000, hasta: today - 1 };
  }
  return { desde: today - Number(periodo) * DAY_MS, hasta: today - 1 };
}

export async function revenue({ env, periodo = '30', fetchImpl = fetch, now = Date.now(), sleep = realSleep, clock = Date.now }) {
  const key = REVENUE_PERIODS.includes(String(periodo)) ? String(periodo) : '30';
  const hit = cache.get(key);
  if (hit && now - hit.at < (key === 'hoy' ? HOY_CACHE_MS : CACHE_MS)) return hit.data;
  const { desde, hasta } = revenueRange(key, now);
  const hoy = key === 'hoy';
  const empty = !hoy && hasta < desde; // día 1 del mes: aún no hay días cerrados
  const deadline = clock() + BUDGET_MS;
  const ctx = { env, fetchImpl, now, sleep, clock, deadline, desde, hasta, hoy, empty };
  const [lbank, bingx] = await Promise.all([lbankRevenue(ctx), bingxRevenue(ctx)]);
  const parts = [lbank, bingx].filter((p) => p.configurado);
  const sum = (k) => (parts.some((p) => p[k] != null) ? money(parts.reduce((t, p) => t + (p[k] || 0), 0)) : null);
  const data = {
    periodo: key,
    dias: key === 'hoy' || key === 'mes' ? null : Number(key),
    desde,
    hasta,
    actualizado: now,
    lbank,
    bingx,
    total: {
      volumen: sum('volumen'),
      comision: sum('comision'),
      // false si falta algún dato (un error, o una comisión que el exchange aún no da).
      completo: parts.every((p) => !p.errores.length && p.comisionOk !== false && p.comision != null),
    },
  };
  // Con errores no se guarda: se reintenta en la siguiente consulta.
  if (!lbank.errores?.length && !bingx.errores?.length) cache.set(key, { at: now, data });
  return data;
}

async function lbankRevenue({ env, fetchImpl, now, sleep, clock, deadline, desde, hasta, hoy, empty }) {
  const cfg = readConfig(env);
  if (!cfg.apiKey || !cfg.secretKey) return { configurado: false };
  const out = { configurado: true, volumen: 0, comision: 0, operaron: 0, comisionTotal: null, errores: [] };
  if (empty) return out;
  const get = async (path, params) => {
    if (clock() > deadline) throw new Error('sin tiempo (vuelve a cargar en un momento)');
    await sleep(PACE_MS);
    return lbankGet(path, params, { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 6_000 });
  };
  const pages = async (path, params) => {
    const rows = [];
    for (let p = 0; p < PAGES; p++) {
      const list = await get(path, { ...params, start: p * 100, pageSize: 100 });
      const items = Array.isArray(list) ? list : [];
      rows.push(...items);
      if (items.length < 100) break;
    }
    return rows;
  };
  let owner;
  let direct;
  try {
    owner = await cachedOwner(get, cfg, now);
    if (!owner) throw new Error('LBANK no ha dado el UID de tu clave');
    const { members } = await cachedTeam(get, now);
    const ownerId = String(owner.openId || owner.numOpenId).toUpperCase();
    direct = new Set(members.filter((m) => m?.directInvitation).map((m) => String(m.openId || '').toUpperCase()).filter((u) => u && u !== ownerId));
  } catch (err) {
    out.errores.push(`equipo: ${errText(err)}`);
    return out;
  }
  const isDirect = (r) => direct.has(String(r?.openId || '').toUpperCase());
  if (hoy) {
    // Hoy: la comisión que LBANK aún no ha pagado de cada directo (/commission/unsettled:
    // lo de hoy y, antes de las 10:00 de China, también lo de ayer). Sin volumen.
    out.volumen = null;
    try {
      const rows = (await pages('/affiliate-api/v2/commission/unsettled', { tradeType: '1' })).filter(isDirect).filter((r) => STABLE.test(String(r.coin || 'usdt')));
      out.comision = money(rows.reduce((t, r) => t + num(r.returnCommission), 0));
      out.operaron = new Set(rows.filter((r) => num(r.fee) > 0 || num(r.returnCommission) > 0).map((r) => r.openId)).size;
    } catch (err) {
      out.comision = null;
      out.errores.push(`comisión de hoy: ${errText(err)}`);
    }
    return out;
  }
  try {
    const rows = (await pages('/affiliate-api/v2/commission/details/trade_with_deduction', { startTime: desde, endTime: hasta })).filter(isDirect);
    out.volumen = money(rows.reduce((s, r) => s + num(r.turnover), 0));
    out.operaron = new Set(rows.filter((r) => num(r.turnover) > 0).map((r) => r.openId)).size;
  } catch (err) {
    out.errores.push(`volumen: ${errText(err)}`);
  }
  try {
    const rows = (await pages('/affiliate-api/v2/commission/details/trade', { tradeType: '1', startTime: desde, endTime: hasta })).filter(isDirect);
    out.comision = money(rows.filter((r) => STABLE.test(String(r.coin || 'usdt'))).reduce((s, r) => s + num(r.commission), 0));
  } catch (err) {
    out.errores.push(`comisión: ${errText(err)}`);
  }
  try {
    const rows = await get('/affiliate-api/v2/commission/stats/symbol/list', { ...owner, tradeType: '10', startTime: desde, endTime: hasta, start: 0, pageSize: 100 });
    out.comisionTotal = money((Array.isArray(rows) ? rows : []).reduce((s, r) => s + num(r.usdtAmount), 0));
  } catch (err) {
    out.errores.push(`comisión total: ${errText(err)}`);
  }
  return out;
}

async function bingxRevenue({ env, fetchImpl, now, sleep, clock, deadline, desde, hasta, hoy, empty }) {
  if (!hasBingx(env)) return { configurado: false };
  const out = { configurado: true, volumen: 0, comision: 0, operaron: 0, comisionOk: true, errores: [] };
  if (empty) return out;
  let direct;
  try {
    const team = await cachedBingxTeam(env, { fetchImpl, now, sleep, clock, deadline });
    direct = new Set(team.filter((m) => m?.directInvitation).map((m) => String(m.uid)));
  } catch (err) {
    out.errores.push(`equipo: ${errText(err)}`);
    return out;
  }
  try {
    const opts = bingxConfig(env);
    const active = new Set();
    let rows = 0;
    let withCommission = 0;
    for (let from = desde; from <= hasta; from += 7 * DAY_MS) {
      const to = Math.min(hasta, from + 7 * DAY_MS - 1);
      for (let page = 1; page <= PAGES; page++) {
        if (clock() > deadline) throw new Error('sin tiempo (vuelve a cargar en un momento)');
        await sleep(PACE_MS);
        const data = await bingxGet('/openApi/agent/v1/reward/commissionDataList', { startTime: from, endTime: to, pageIndex: page, pageSize: 100 }, { ...opts, fetchImpl, now: clock() });
        const list = Array.isArray(data?.list) ? data.list : [];
        for (const r of list) {
          if (!direct.has(String(r.uid))) continue;
          rows++;
          const vol = num(has(r, 'tradingVolume') ? r.tradingVolume : r.swapTradingVolume);
          out.volumen += vol;
          if (has(r, 'commissionVolume') || has(r, 'swapCommissionVolume')) {
            withCommission++;
            out.comision += num(has(r, 'commissionVolume') ? r.commissionVolume : r.swapCommissionVolume);
          }
          if (vol > 0) active.add(String(r.uid));
        }
        if (list.length < 100) break;
      }
    }
    out.volumen = money(out.volumen);
    out.comision = money(out.comision);
    out.operaron = active.size;
    // Si BingX no manda el campo de la comisión, no se enseña un 0 falso.
    out.comisionOk = rows === 0 || withCommission > 0;
    // Hoy: BingX da cada día al día siguiente; sin filas, no hay dato (no es un 0).
    if (hoy && rows === 0) {
      out.volumen = null;
      out.comision = null;
      out.sinDatos = true;
    }
  } catch (err) {
    out.errores.push(`volumen: ${errText(err)}`);
  }
  return out;
}
