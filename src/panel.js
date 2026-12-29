/* ---------- Panel de administración: resumen y socios por periodo
   (GET /api/admin/panel?vista=dia|semana|mes&fecha=AAAA-MM-DD; lo pidió el
   dueño el 29-12-2026: «la máxima información posible, bien organizada»).

   - Periodo: un día, una semana (de lunes a domingo) o un mes, en días de
     España. Nunca pasa de hoy. Con «anterior» y «siguiente» para moverse.
   - Totales de ahora: cuentas creadas en la web, confirmadas, con y sin
     depósito, operan, UID sin validar… (la fase sale de la tarea de correos).
   - En el periodo: cuentas nuevas, confirmadas, depósitos y primeras
     operaciones, páginas vistas, visitas, entradas y el volumen de futuros de
     los socios de LBANK (del historial por días que guarda el ranking cada
     hora, v1/rk/<uid>; hoy, lo que falta lo da el volumen de la semana) y
     de BingX (v1/bingx/bx:<uid>, al día cada hora con syncBingxVolumes y
     cuando el socio entra; lo pidió el dueño el 29-12-2026).
   - Socios: uno por fila, con su fase, depósito, volumen del periodo y de
     siempre, rango y última entrada.
   Nada de contraseñas ni enlaces de confirmación. Solo para el dueño. */
import { madridDay } from './estadisticas.js';
import { EXCHANGES, rankForVolume } from './tiers.js';
import { RANKING, rankingAccounts } from './ranking.js';
import { parseBingxUid } from './bingx.js';
import { log } from './log.js';

const DAY = 86_400_000;
const LBANK_OFFSET = 8 * 3_600_000; // los días de LBANK empiezan a las 00:00 de UTC+8
export const PANEL_VIEWS = ['dia', 'semana', 'mes'];
export const PANEL_MAX_DAYS = 31;

export const PHASES = {
  uid: 'UID sin validar',
  deposito: 'Sin depósito',
  operar: 'Depositó, sin operar',
  activo: 'Opera',
  inactivo: 'Inactivo (30+ días)',
};
const DEPOSITED = new Set(['operar', 'activo', 'inactivo']);
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// AAAA-MM-DD ± n días (en UTC, sin horas: sin líos de cambio de hora).
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const validDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
const short = (d) => {
  const [, m, day] = d.split('-').map(Number);
  return `${day} ${MONTHS[m - 1].slice(0, 3)}`;
};

/** El periodo pedido: días (de España) de `desde` a `hasta`, sin pasar de hoy. */
export function panelRange(vista, fecha, now = Date.now()) {
  const today = madridDay(now);
  const view = PANEL_VIEWS.includes(vista) ? vista : 'dia';
  let day = validDay(fecha) && fecha <= today ? fecha : today;
  if (day < '2020-01-01') day = today;
  let from;
  let to;
  let name;
  let prev;
  let next;
  if (view === 'dia') {
    from = to = day;
    name = day === today ? 'Hoy' : day === addDays(today, -1) ? 'Ayer' : short(day);
    prev = addDays(day, -1);
    next = addDays(day, 1);
  } else if (view === 'semana') {
    const wd = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
    from = addDays(day, -wd);
    to = addDays(from, 6);
    name = from <= today && today <= to ? 'Esta semana' : `${short(from)} – ${short(to)}`;
    prev = addDays(from, -7);
    next = addDays(from, 7);
  } else {
    from = `${day.slice(0, 7)}-01`;
    const [y, m] = day.split('-').map(Number);
    to = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1);
    name = `${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`;
    if (today >= from && today <= to) name = `Este mes · ${name}`;
    prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}-01`;
    next = addDays(to, 1);
  }
  const end = to > today ? today : to;
  const days = [];
  for (let d = from; d <= end && days.length < PANEL_MAX_DAYS; d = addDays(d, 1)) days.push(d);
  return { vista: view, fecha: day, desde: from, hasta: to, hoy: today, nombre: name, anterior: prev, siguiente: next <= today ? next : null, dias: days };
}

// El día de España de un instante ISO (o null).
const dayOf = (v) => (v && !Number.isNaN(Date.parse(v)) ? madridDay(Date.parse(v)) : null);
// El día de LBANK (fecha de UTC+8) de una clave del historial.
const lbankDay = (ms) => new Date(Number(ms) + LBANK_OFFSET).toISOString().slice(0, 10);
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Volumen por día de cada socio: { byId: Map(accountId → { perDay, vida }),
 * lbank, bingx } (si se pudo leer cada uno). `store`: el del ranking.
 */
export async function memberVolumes({ accounts, store, now = Date.now() }) {
  const out = new Map();
  if (!store) return { byId: out, ok: false, lbank: false, bingx: false, actualizado: null };
  let saved = null;
  let lbankOk = true;
  try {
    saved = await store.get(RANKING.key);
  } catch (err) {
    lbankOk = false;
    log('aviso', 'panel_ranking_sin_leer', { error: err.message });
  }
  lbankOk = lbankOk && Boolean(saved);
  const today = madridDay(now);
  const lbankToday = lbankDay(Math.floor((now + LBANK_OFFSET) / DAY) * DAY - LBANK_OFFSET);
  const weekVol = new Map((saved?.filas || []).map((f) => [f.id, Number(f.volumen) || 0]));
  const weekStart = Number(saved?.semana) || 0;
  const thisWeek = weekStart && now - weekStart < 7 * DAY;
  let fallos = 0;
  let bingxOk = true;
  // Los días de LBANK y BingX (00:00 de UTC+8) que acaban después de hoy en España, a hoy.
  const toDays = (days) => {
    const perDay = {};
    for (const [k, amount] of Object.entries(days || {})) {
      const n = Number(amount) || 0;
      if (n <= 0) continue;
      const d = lbankDay(k) > today ? today : lbankDay(k);
      perDay[d] = (perDay[d] || 0) + n;
    }
    return perDay;
  };
  const read = async (key) => {
    try {
      return (await store.get(key))?.days || {};
    } catch { // sin log: se cuentan y se registran juntos (panel_historial_sin_leer)
      fallos += 1;
      return {};
    }
  };
  const lbankJobs = lbankOk
    ? rankingAccounts(accounts).map(async (who) => {
        const days = await read(`v1/rk/${who.uid}`);
        const perDay = toDays(days);
        let inWeek = 0;
        if (thisWeek) for (const [k, n] of Object.entries(days)) if (Number(k) >= weekStart && Number(n) > 0) inWeek += Number(n);
        // Hoy: el historial llega hasta ayer; lo que falta, del volumen de la semana.
        const extra = thisWeek ? Math.max(0, (weekVol.get(who.id) || 0) - inWeek) : 0;
        if (extra > 0.005) {
          const d = lbankToday > today ? today : lbankToday;
          perDay[d] = (perDay[d] || 0) + extra;
        }
        out.set(who.id, { perDay, vida: Number(saved?.vida?.[who.uid]?.total) || 0 });
      })
    : [];
  const bingxJobs = accounts
    .filter((a) => a.exchange === 'bingx' && a.verified && !a.master && parseBingxUid(a.uid))
    .map(async (a) => {
      const before = fallos;
      const perDay = toDays(await read(`v1/bingx/bx:${parseBingxUid(a.uid)}`));
      if (fallos > before) bingxOk = false;
      out.set(a.id, { perDay, vida: 0 });
    });
  await Promise.all([...lbankJobs, ...bingxJobs]);
  if (fallos) log('aviso', 'panel_historial_sin_leer', { fallos });
  return { byId: out, ok: lbankOk || (bingxOk && bingxJobs.length > 0), lbank: lbankOk, bingx: bingxOk, actualizado: Number(saved?.actualizado) || null };
}

const sumKeys = (days, key) => days.reduce((s, d) => s + (Number(d?.[key]) || 0), 0);

/** Todo el panel del periodo. */
export async function adminPanel({ accounts, stats, store, now = Date.now(), vista = 'dia', fecha = null }) {
  const range = panelRange(vista, fecha, now);
  const inRange = (d) => Boolean(d) && d >= range.desde && d <= range.hasta;
  const [all, counters] = await Promise.all([
    accounts.all(),
    Promise.all(range.dias.map((d) => (stats ? stats.day(d).catch((err) => (log('aviso', 'estadisticas_sin_leer', { dia: d, error: err.message }), {})) : {}))),
  ]);
  const list = all.filter((a) => !a.master);
  const vol = await memberVolumes({ accounts: list, store, now });

  const socios = list.map((a) => {
    const v = vol.byId.get(a.id);
    const isBingx = a.exchange === 'bingx';
    const known = a.verified && (isBingx ? vol.bingx && Boolean(v) : vol.lbank);
    const periodo = v ? round2(range.dias.reduce((s, d) => s + (v.perDay[d] || 0), 0)) : null;
    const vida = v ? round2(Math.max(v.vida, Object.values(v.perDay).reduce((s, n) => s + n, 0))) : null;
    const stage = a.verified ? a.mail_stage ?? null : null;
    return {
      id: a.id,
      alias: a.alias || null,
      telegram: a.telegram || null,
      email: a.email,
      uid: a.uid,
      exchange: EXCHANGES[a.exchange] || a.exchange || 'LBANK',
      alta: a.created_at || null,
      confirmado: Boolean(a.verified),
      fase: a.verified ? stage : 'sin_confirmar',
      deposito: !a.verified || stage == null ? null : DEPOSITED.has(stage),
      volumen: known ? periodo ?? 0 : null,
      vida: known ? vida ?? 0 : null,
      rango: known ? rankForVolume(vida ?? 0)?.nombre ?? null : null,
      entrada: a.last_login || null,
      cashback: a.cb_estado || null,
      foto: Boolean(a.foto_at),
      bajaEmails: Boolean(a.mail_optout),
      nuevo: inRange(dayOf(a.created_at)),
      cambio: a.mail_stage_prev && inRange(dayOf(a.mail_changed_at)) ? { de: a.mail_stage_prev, a: a.mail_stage } : null,
    };
  });

  const members = socios.filter((s) => s.confirmado);
  const count = (fn) => socios.filter(fn).length;
  const depositos = socios.filter((s) => s.cambio && ['uid', 'deposito'].includes(s.cambio.de) && DEPOSITED.has(s.cambio.a) && s.cambio.a !== 'inactivo');
  const primeras = socios.filter((s) => s.cambio && ['uid', 'deposito', 'operar'].includes(s.cambio.de) && s.cambio.a === 'activo');
  const volumen = round2(members.reduce((s, m) => s + (m.volumen || 0), 0));

  const totales = {
    cuentas: socios.length,
    confirmados: members.length,
    sinConfirmar: socios.length - members.length,
    conDeposito: count((s) => s.deposito === true),
    sinDeposito: count((s) => s.deposito === false),
    sinRevisar: count((s) => s.confirmado && s.fase == null),
    uidMal: count((s) => s.fase === 'uid'),
    operan: count((s) => s.fase === 'activo'),
    inactivos: count((s) => s.fase === 'inactivo'),
    sinOperar: count((s) => s.fase === 'operar'),
    lbank: members.filter((s) => s.exchange === 'LBANK').length,
    bingx: members.filter((s) => s.exchange === 'BingX').length,
    conAlias: count((s) => s.alias),
    conTelegram: count((s) => s.telegram),
    conFoto: count((s) => s.foto),
    bajasEmails: count((s) => s.bajaEmails),
    cashbackPendiente: count((s) => s.cashback === 'pendiente'),
    vida: round2(members.reduce((s, m) => s + (m.vida || 0), 0)),
  };
  const enPeriodo = {
    cuentas: count((s) => s.nuevo),
    confirmados: list.filter((a) => a.verified && inRange(dayOf(a.verified_at))).length,
    depositos: depositos.length,
    primeras: primeras.length,
    volumen: vol.ok ? volumen : null,
    operaron: vol.ok ? members.filter((m) => m.volumen > 0).length : null,
    paginas: sumKeys(counters, 'visitas:paginas'),
    visitas: sumKeys(counters, 'visitas:entradas'),
    entradas: sumKeys(counters, 'entradas:cuenta'),
    registros: sumKeys(counters, 'registros'),
    activos: list.filter((a) => inRange(dayOf(a.last_login))).length,
    cashback: sumKeys(counters, 'cashback:solicitudes'),
  };
  // Día a día (para el gráfico): cuentas nuevas, páginas y volumen.
  const serie = range.dias.map((d, i) => ({
    dia: d,
    cuentas: list.filter((a) => dayOf(a.created_at) === d).length,
    paginas: Number(counters[i]?.['visitas:paginas']) || 0,
    volumen: vol.ok ? round2([...vol.byId.values()].reduce((s, v) => s + (v.perDay[d] || 0), 0)) : null,
  }));
  // Embudo de ahora: de la cuenta creada a operar.
  const embudo = [
    ['Cuenta creada', totales.cuentas],
    ['Email confirmado', totales.confirmados],
    ['UID validado', totales.confirmados - totales.uidMal - totales.sinRevisar],
    ['Con depósito', totales.conDeposito],
    ['Ha operado', totales.operan + totales.inactivos],
  ];
  return {
    periodo: range,
    actualizado: now,
    volumenActualizado: vol.actualizado,
    volumenOk: vol.ok,
    volumenBingx: vol.bingx,
    totales,
    enPeriodo,
    embudo,
    serie,
    socios: socios.map(({ cambio, ...s }) => ({ ...s, cambio: cambio ? `${PHASES[cambio.de] || cambio.de} → ${PHASES[cambio.a] || cambio.a}` : null })),
    fases: PHASES,
  };
}
