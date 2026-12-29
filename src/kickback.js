/* ==========================================================================
   ¿El 10 % que devuelves con tu código de LBANK vale también para los que ya
   se registraron, o solo para los nuevos? (GET /api/admin/kickback?cambio=ms,
   sección «Comprobar el 10 %» del panel de admin).

   LBANK no lo documenta, así que se mira socio a socio:
   - /commission/details/trade_with_deduction (sin UID: todo el equipo; por
     días cerrados de LBANK, T-1): `commission` = la comisión que RECIBE ese
     socio (TOB y TOC, en USDT). Un socio normal recibe 0; si le llega el
     10 %, recibe algo desde el día del cambio. Se pide un tramo antes del
     cambio (3 días) y otro desde el día del cambio hasta ayer.
   - /commission/unsettled (futuros, sin UID): por socio, fee, netFee y
     returnCommission de los 2 últimos días aún sin pagar. Sale en horas; el
     documento no deja claro de quién es returnCommission, así que se enseña
     como porcentaje de netFee para ver si cambia.
   - /future/tradePageNew (userType ALL): cuántas veces ha operado cada socio
     antes y después de la hora del cambio (sus campos de comisión llegan
     casi siempre vacíos: no se usan).
   Los días de LBANK van en hora de China (empiezan a las 17:00 de España).
   Solo lee. Se guarda 1 minuto por hora de cambio pedida.
   ========================================================================== */

import { log } from './log.js';
import { lbankGet } from './lbank.js';
import { readConfig } from './member.js';
import { cachedOwner, cachedTeam } from './afiliados.js';
import { DAY_MS, dayStart } from './history.js';

const HOUR = 3_600_000;
const FILL_PAGES = 3;
const FILL_PACE_MS = 700; // tradePageNew: 10 consultas cada 10 s
const COM_PACE_MS = 1_200; // comisiones: 5 consultas cada 10 s
const BEFORE_DAYS = 3;
const BUDGET_MS = 8_000;
const CACHE_MS = 60_000;
const cache = new Map();
export const resetKickback = () => cache.clear();

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const money = (n) => Math.round(n * 100) / 100;
const errText = (err) => String(err?.message || err).slice(0, 160);
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const madrid = (ms) => new Date(ms).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
const idOf = (r) => String(r?.openId || r?.memberOpenId || r?.numOpenId || '').toUpperCase();

export async function kickbackCheck({ env, fetchImpl = fetch, now = Date.now(), cambio = null, sleep = realSleep, clock = Date.now }) {
  const cfg = readConfig(env);
  if (!cfg.apiKey || !cfg.secretKey) return { configurado: false };
  if (!cambio) return { configurado: true, cambio: null, errores: [], socios: [], veredicto: { clave: 'sin_hora', texto: 'Pon la fecha y la hora en que cambiaste el código y pulsa Comprobar.' } };
  const hit = cache.get(cambio);
  if (hit && now - hit.at < CACHE_MS) return hit.data;

  const deadline = clock() + BUDGET_MS;
  const getter = (pace) => async (path, params) => {
    if (clock() > deadline) throw new Error('sin tiempo');
    await sleep(pace);
    return lbankGet(path, params, { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 6_000 });
  };
  const getFill = getter(FILL_PACE_MS);
  const getCom = getter(COM_PACE_MS);
  const out = { configurado: true, cambio, errores: [] };
  const fail = (name) => (err) => {
    log('aviso', 'kickback_fallo', { parte: name, error: errText(err) });
    out.errores.push(`${name}: ${errText(err)}`);
    return null;
  };

  const owner = await cachedOwner(getCom, cfg, now).catch(fail('dueño de la clave') /* sin log: fail() lo registra (kickback_fallo) */);
  if (!owner) return out;
  const ownerId = String(owner.openId || owner.numOpenId).toUpperCase();
  const registered = new Map();
  const team = await cachedTeam(getFill, now).catch(fail('equipo') /* sin log: fail() lo registra (kickback_fallo) */);
  for (const m of team?.members || []) registered.set(idOf(m), num(m?.createTime) || null);

  // Días de LBANK: el del cambio, los 3 anteriores y hoy (sin cerrar).
  const changeDay = dayStart(cambio);
  const today = dayStart(now);
  out.dia = { cambio: changeDay, hoy: today, desdeAntes: changeDay - BEFORE_DAYS * DAY_MS };
  // LBANK liquida el día siguiente a partir de las 10:00 de China: desde entonces ya hay datos de después del cambio.
  out.listo = changeDay + DAY_MS + 10 * HOUR;
  out.hayDespues = now >= out.listo;

  const rows = new Map();
  const row = (uid) => {
    if (!rows.has(uid)) rows.set(uid, { uid, registro: registered.get(uid) ?? null, opsAntes: 0, opsDespues: 0, recibeAntes: null, feeAntes: null, recibeDespues: null, feeDespues: null, pendiente: null });
    return rows.get(uid);
  };

  // Comisión recibida por socio en un tramo de días cerrados (todas las páginas).
  const received = async (startTime, endTime) => {
    const list = [];
    for (let start = 0; start < 1000; start += 100) {
      const page = await getCom('/affiliate-api/v2/commission/details/trade_with_deduction', { startTime, endTime, start, pageSize: 100 });
      const items = Array.isArray(page) ? page : [];
      list.push(...items);
      if (items.length < 100) break;
    }
    return list;
  };

  const commissions = (async () => {
    const before = await received(out.dia.desdeAntes, changeDay - 1).catch(fail('comisión antes del cambio') /* sin log: fail() lo registra (kickback_fallo) */);
    for (const r of before || []) {
      const x = row(idOf(r));
      x.recibeAntes = money((x.recibeAntes || 0) + num(r.commission));
      x.feeAntes = money((x.feeAntes || 0) + num(r.fee));
    }
    if (out.hayDespues) {
      const after = await received(Math.max(changeDay, today - 30 * DAY_MS), today).catch(fail('comisión después del cambio') /* sin log: fail() lo registra (kickback_fallo) */);
      for (const r of after || []) {
        const x = row(idOf(r));
        x.recibeDespues = money((x.recibeDespues || 0) + num(r.commission));
        x.feeDespues = money((x.feeDespues || 0) + num(r.fee));
      }
    }
    try {
      for (let start = 0; start < 500; start += 100) {
        const page = await getCom('/affiliate-api/v2/commission/unsettled', { tradeType: '1', start, pageSize: 100 });
        const items = Array.isArray(page) ? page : [];
        for (const r of items) {
          const x = row(idOf(r));
          const p = x.pendiente || { netFee: 0, ret: 0 };
          p.netFee += num(r.netFee) || num(r.fee);
          p.ret += num(r.returnCommission);
          x.pendiente = p;
        }
        if (items.length < 100) break;
      }
    } catch (err) {
      // sin log: fail() lo registra (kickback_fallo)
      fail('pendiente')(err);
    }
  })();

  const fills = (async () => {
    try {
      for (let pageNo = 1; pageNo <= FILL_PAGES; pageNo++) {
        const page = await getFill('/affiliate-api/v2/future/tradePageNew', { ...owner, userType: 'ALL', startTime: Math.max(cambio - 24 * HOUR, now - 72 * HOUR), endTime: now, pageSize: 100, pageNo });
        const list = Array.isArray(page?.resultList) ? page.resultList : [];
        for (const f of list) {
          const t = num(f?.tradetime) * 1000 || num(f?.inserttime) * 1000;
          const x = row(idOf(f));
          if (t >= cambio) x.opsDespues += 1;
          else x.opsAntes += 1;
        }
        if (!page?.hasNext || !list.length) break;
      }
    } catch (err) {
      // sin log: fail() lo registra (kickback_fallo)
      fail('operaciones')(err);
    }
  })();

  await Promise.all([commissions, fills]);

  const socios = [...rows.values()]
    .filter((r) => r.uid && r.uid !== ownerId)
    .map((r) => ({
      ...r,
      antiguo: r.registro == null ? null : r.registro < cambio,
      pendientePct: r.pendiente?.netFee > 0 ? Math.round((r.pendiente.ret / r.pendiente.netFee) * 1000) / 10 : null,
      pendiente: r.pendiente ? money(r.pendiente.ret) : null,
    }))
    .sort((a, b) => b.opsDespues - a.opsDespues || (b.feeDespues || 0) - (a.feeDespues || 0) || (b.feeAntes || 0) - (a.feeAntes || 0));
  out.socios = socios.slice(0, 80);
  out.veredicto = verdict(out);
  cache.set(cambio, { at: now, data: out });
  return out;
}

function verdict(out) {
  const old = out.socios.filter((r) => r.antiguo !== false);
  if (!out.hayDespues) {
    const traded = old.filter((r) => r.opsDespues > 0).length;
    return {
      clave: 'esperando_dia',
      texto: `LBANK da lo que recibe cada socio al día siguiente de operar. Para lo que operen desde tu cambio, vuelve a mirar a partir del ${madrid(out.listo)} (hora de España).${traded ? ` ${traded} socio${traded > 1 ? 's' : ''} antiguo${traded > 1 ? 's han' : ' ha'} operado ya después del cambio.` : ' Todavía no ha operado ningún socio antiguo después del cambio.'}`,
    };
  }
  const traded = old.filter((r) => (r.feeDespues || 0) > 0);
  if (!traded.length) return { clave: 'esperando', texto: 'Ningún socio antiguo ha operado en los días cerrados desde el cambio. Vuelve a mirar cuando operen.' };
  const gets = traded.filter((r) => (r.recibeDespues || 0) > 0);
  if (gets.length === traded.length) return { clave: 'todos', texto: `Vale para todos: los ${gets.length} socios antiguos que han operado desde el cambio ya reciben comisión.` };
  if (!gets.length) return { clave: 'nuevos', texto: `Solo para los nuevos: ninguno de los ${traded.length} socios antiguos que han operado desde el cambio recibe comisión.` };
  return { clave: 'mixto', texto: `Mixto: ${gets.length} socios antiguos reciben comisión y ${traded.length - gets.length} no. Puede depender del código con el que se registró cada uno.` };
}
