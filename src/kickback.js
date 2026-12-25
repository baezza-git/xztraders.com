/* ==========================================================================
   ¿El 10 % que devuelves con tu código de LBANK vale también para los que ya
   se registraron, o solo para los nuevos? (GET /api/admin/kickback,
   sección «Comprobar el 10 %» del panel de admin).

   LBANK no lo documenta, así que se mira en las operaciones reales.
   /future/tradePageNew (userType ALL, desde el dueño de la clave) da cada
   operación del equipo, a los 1-2 minutos, con:
   - memberOpenId: quién operó;
   - fee / payFee: la comisión de trading (payFee, lo que pagó de verdad);
   - commission: lo que te llega a ti de esa operación (puede venir vacío
     unos minutos, hasta que LBANK enlaza el registro de comisión);
   - rebateRatio: el «porcentaje de comisión» que pone LBANK (el documento no
     dice de quién, por eso se cruza con commission / payFee).
   Tu parte = commission / payFee. Si devuelves el 10 % a un socio, tu parte de
   ese socio baja (por ejemplo del 80 % al 70 %).

   Con la hora del cambio: se compara, socio a socio, tu parte antes y después.
   Si baja en los que se registraron antes del cambio, vale para todos. Sin la
   hora: se busca en cada socio el momento en que su parte cambia.
   Solo lee. Se guarda 1 minuto por hora de cambio pedida.
   ========================================================================== */

import { lbankGet } from './lbank.js';
import { readConfig } from './member.js';
import { cachedOwner, cachedTeam } from './afiliados.js';

const HOUR = 3_600_000;
const PAGES = 6; // hasta 600 operaciones
const PACE_MS = 700; // tradePageNew: 10 consultas cada 10 s
const BUDGET_MS = 8_000;
const CACHE_MS = 60_000;
const DROP = 0.05; // 5 puntos menos de tu parte = cambio
const cache = new Map();
export const resetKickback = () => cache.clear();

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const errText = (err) => String(err?.message || err).slice(0, 160);
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (x) => (x == null ? null : Math.round(x * 1000) / 10);

// Tu parte (commission / payFee) de una lista de operaciones, o null si ninguna trae comisión.
function share(fills) {
  let com = 0;
  let base = 0;
  for (const f of fills) {
    if (f.com == null || !f.base) continue;
    com += f.com;
    base += f.base;
  }
  return base > 0 ? com / base : null;
}
const ratios = (fills) => [...new Set(fills.map((f) => f.ratio).filter(Boolean))];

export async function kickbackCheck({ env, fetchImpl = fetch, now = Date.now(), cambio = null, sleep = realSleep, clock = Date.now }) {
  const key = String(cambio || '');
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.data;

  const cfg = readConfig(env);
  if (!cfg.apiKey || !cfg.secretKey) return { configurado: false };
  const deadline = clock() + BUDGET_MS;
  const get = async (path, params) => {
    if (clock() > deadline) throw new Error('sin tiempo');
    await sleep(PACE_MS);
    return lbankGet(path, params, { apiKey: cfg.apiKey, secretKey: cfg.secretKey, baseUrl: cfg.baseUrl, fetchImpl, timeoutMs: 6_000 });
  };
  const out = { configurado: true, cambio, errores: [] };

  const owner = await cachedOwner(get, cfg, now).catch((err) => {
    out.errores.push(`dueño de la clave: ${errText(err)}`);
    return null;
  });
  if (!owner) return out;
  const ownerId = String(owner.openId || owner.numOpenId).toUpperCase();

  const registered = new Map();
  try {
    const { members } = await cachedTeam(get, now);
    for (const m of members) registered.set(String(m?.openId || m?.numOpenId || '').toUpperCase(), num(m?.createTime) || null);
  } catch (err) {
    out.errores.push(`equipo: ${errText(err)}`);
  }

  // Operaciones: desde 24 h antes del cambio (o las últimas 48 h), como mucho 3 días.
  const from = Math.max(now - 72 * HOUR, cambio ? cambio - 24 * HOUR : now - 48 * HOUR);
  out.desde = from;
  const fills = [];
  try {
    for (let pageNo = 1; pageNo <= PAGES; pageNo++) {
      const page = await get('/affiliate-api/v2/future/tradePageNew', { ...owner, userType: 'ALL', startTime: from, endTime: now, pageSize: 100, pageNo });
      const list = Array.isArray(page?.resultList) ? page.resultList : [];
      fills.push(...list);
      out.mas = Boolean(page?.hasNext);
      if (!out.mas || !list.length) break;
    }
  } catch (err) {
    out.errores.push(`operaciones: ${errText(err)}`);
  }

  const byMember = new Map();
  let pendientes = 0;
  for (const x of fills) {
    const uid = String(x?.memberOpenId || '').toUpperCase();
    if (!uid || uid === ownerId) continue;
    const payFee = num(x?.payFee);
    const base = payFee > 0 ? payFee : num(x?.fee);
    const hasCom = x?.commission != null && String(x.commission).trim() !== '';
    if (!hasCom) pendientes += 1;
    const f = { t: num(x?.tradetime) * 1000 || num(x?.inserttime) * 1000, base, com: hasCom ? num(x.commission) : null, ratio: x?.rebateRatio != null && String(x.rebateRatio).trim() !== '' ? String(x.rebateRatio) : null };
    if (!byMember.has(uid)) byMember.set(uid, []);
    byMember.get(uid).push(f);
  }
  out.ops = [...byMember.values()].reduce((s, l) => s + l.length, 0);
  out.sinComision = pendientes;

  const socios = [];
  for (const [uid, list] of byMember) {
    list.sort((a, b) => a.t - b.t);
    const reg = registered.get(uid) ?? null;
    const row = { uid, registro: reg, ops: list.length, primera: list[0].t, ultima: list.at(-1).t };
    if (cambio) {
      const before = list.filter((f) => f.t < cambio);
      const after = list.filter((f) => f.t >= cambio);
      Object.assign(row, {
        antiguo: reg == null ? null : reg < cambio,
        opsAntes: before.length,
        opsDespues: after.length,
        parteAntes: pct(share(before)),
        parteDespues: pct(share(after)),
        ratioAntes: ratios(before),
        ratioDespues: ratios(after),
      });
    } else {
      // Sin hora: la primera operación en la que su parte baja 5 puntos frente a las anteriores.
      let detected = null;
      for (let i = 1; i < list.length && !detected; i++) {
        const prev = share(list.slice(0, i));
        const cur = share([list[i]]);
        if (prev != null && cur != null && prev - cur >= DROP) detected = list[i].t;
      }
      Object.assign(row, { parte: pct(share(list)), parteInicio: pct(share(list.slice(0, Math.ceil(list.length / 2)))), parteFinal: pct(share(list.slice(Math.ceil(list.length / 2)))), ratios: ratios(list), cambioDetectado: detected });
    }
    socios.push(row);
  }
  socios.sort((a, b) => b.ultima - a.ultima);
  out.socios = socios.slice(0, 60);
  out.veredicto = verdict(out, cambio);
  cache.set(key, { at: now, data: out });
  return out;
}

function verdict(out, cambio) {
  const s = out.socios;
  if (!s.length) return { clave: 'sin_datos', texto: 'Ningún socio ha operado en estas horas. Vuelve a mirar cuando operen.' };
  if (!cambio) {
    const changed = s.filter((r) => r.cambioDetectado);
    if (changed.length) return { clave: 'detectado', texto: `Tu parte ha bajado en ${changed.length} socio${changed.length > 1 ? 's' : ''} en estas horas. Pon la hora del cambio para confirmarlo.` };
    return { clave: 'sin_hora', texto: 'Tu parte no cambia en ningún socio en estas horas. Pon la hora del cambio para compararlo bien.' };
  }
  const old = s.filter((r) => r.antiguo !== false && r.opsDespues > 0 && r.parteDespues != null);
  if (!old.length) return { clave: 'esperando', texto: 'Aún no ha operado después del cambio ningún socio que se registrara antes. Vuelve a mirar cuando operen.' };
  const lower = old.filter((r) => r.parteAntes != null && r.parteAntes - r.parteDespues >= DROP * 100);
  const same = old.filter((r) => r.parteAntes != null && r.parteAntes - r.parteDespues < DROP * 100);
  if (lower.length && !same.length) return { clave: 'todos', texto: `Vale para todos: en los ${lower.length} socios antiguos que han operado después del cambio, tu parte ha bajado.` };
  if (same.length && !lower.length) return { clave: 'nuevos', texto: `Solo para los nuevos: en los ${same.length} socios antiguos que han operado después del cambio, tu parte sigue igual.` };
  if (lower.length && same.length) return { clave: 'mixto', texto: `Mixto: tu parte ha bajado en ${lower.length} socios antiguos y sigue igual en ${same.length}. Puede depender del código con el que se registró cada uno.` };
  return { clave: 'dudoso', texto: 'Los socios antiguos que han operado después del cambio no operaron antes en estas horas, así que no hay con qué comparar. Mira su parte después del cambio: si es unos 10 puntos menor que la habitual, vale para todos.' };
}
