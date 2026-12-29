/* ==========================================================================
   Informe diario por email (netlify/functions/informe-cron.mjs → informe-job.mjs, cada mañana
   a las 08:37 de Madrid en invierno, 09:37 en verano) con los datos del día
   anterior: socios y fases, cambios de fase, registros, visitas, emails
   enviados, salud de las tareas automáticas y errores. Se manda a REPORT_TO
   (variable de Netlify; no se guarda en el código).
   Desde el 29-12-2026 (lo pidió el dueño), también el dinero de los socios
   (depósitos de ayer, los grandes, y quién perdió o ganó dinero operando y
   las posibles liquidaciones, estimado con el saldo: src/dinero.js), su
   volumen de ayer (src/panel.js) y el precio de BTC, ETH y SOL
   (src/mercado-dia.js).
   Datos: la tabla socios (cuentas) y la tabla estadisticas (contadores).
   ========================================================================== */

import { createHmac } from 'node:crypto';
import { madridDay } from './estadisticas.js';
import { EXCHANGES } from './tiers.js';
import { cashbackSummary, cashbackWorkbook } from './solicitudes.js';
import { log } from './log.js';
import { MONEY, dayBounds, daySummary, estimateResults, memberMoney, monthLiquidations } from './dinero.js';
import { marketDay } from './mercado-dia.js';
import { memberVolumes } from './panel.js';

const DAY = 86_400_000;
// Desde este día existe la vigilancia de cada hora (src/vigilancia.js).
const VIGILANCIA_DESDE = '2026-12-28';
export const RESEND_DAILY_LIMIT = 100; // plan gratis de Resend
const STAGES = [
  ['uid', 'UID sin vincular'],
  ['deposito', 'Socio sin depósito'],
  ['operar', 'Depositado sin operar'],
  ['activo', 'Activo (operó en 30 días)'],
  ['inactivo', 'Inactivo (30+ días sin operar)'],
  [null, 'Aún sin revisar'],
];
// Registro guiado (/empezar/), en orden. main: el camino principal (el %
// que sigue se mide contra el paso principal anterior); los demás son
// desvíos del paso «Eligieron exchange».
const FUNNEL = [
  ['bienvenida', 'Abrieron «Entrar gratis»', true],
  ['exchange', 'Pasaron a elegir exchange', true],
  ['elige', 'Eligieron exchange', true],
  ['enlace', '↳ Abrieron el enlace del exchange', false],
  ['ya-tengo', '↳ Siguieron sin abrir el enlace', false],
  ['uid', 'Llegaron al formulario', true],
  ['datos', 'Pusieron un UID válido', true],
  ['intento', 'Pulsaron «Entrar gratis»', true],
  ['enviado', 'Crearon su cuenta', true],
  ['confirmado', 'Confirmaron el email', true],
];
// Por qué no pudieron crear la cuenta (src/handler.js FUNNEL_ERRORS).
const FUNNEL_ERROR_NAME = {
  email_invalid: 'Email mal escrito',
  password_short: 'Contraseña de menos de 8 caracteres',
  password_long: 'Contraseña demasiado larga',
  invalid_uid: 'UID con formato incorrecto',
  email_taken: 'El email ya tenía cuenta',
  uid_taken: 'El UID ya era de otra cuenta',
  rate_limited: 'Demasiados intentos',
  too_many_uids: 'Demasiados UID desde el mismo sitio',
  bingx_pending: 'BingX aún no disponible',
  unavailable: 'El servidor no respondió',
  otro: 'Otro error',
};

// Junta el embudo de un día (y la semana): por paso, total y por exchange;
// el % que sigue; dónde se queda más gente; errores y los que vuelven.
export function funnelReport(s = {}, week = []) {
  const wk = (key) => week.reduce((a, d) => a + (d[key] || 0), 0);
  let prev = null; // paso principal anterior
  let side = null; // «Eligieron exchange», la base de los desvíos
  const rows = FUNNEL.map(([key, name, main]) => {
    const total = s[`embudo:${key}`] || 0;
    const row = { key, name, main, total, lbank: s[`embudo:${key}:lbank`] || 0, bingx: s[`embudo:${key}:bingx`] || 0, semana: wk(`embudo:${key}`) };
    const base = main ? prev : side;
    row.sigue = base && base.total ? Math.round((total / base.total) * 100) : null;
    if (key === 'elige') side = row;
    if (main) prev = row;
    return row;
  });
  // Dónde se queda más gente: el salto del camino principal que más pierde.
  let stuck = null;
  const mains = rows.filter((r) => r.main);
  for (let i = 1; i < mains.length; i++) {
    const lost = mains[i - 1].total - mains[i].total;
    if (lost > 0 && (!stuck || lost > stuck.lost)) stuck = { from: mains[i - 1].name, to: mains[i].name, lost, of: mains[i - 1].total };
  }
  const errors = Object.keys(FUNNEL_ERROR_NAME)
    .map((k) => [FUNNEL_ERROR_NAME[k], s[`embudo:error:${k}`] || 0])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const elige = rows.find((r) => r.key === 'elige');
  return {
    rows,
    stuck,
    errors,
    exchanges: [['LBANK', elige.lbank], ['BingX', elige.bingx]],
    vuelven: { total: s['embudo:vuelve'] || 0, lbank: s['embudo:vuelve:lbank'] || 0, bingx: s['embudo:vuelve:bingx'] || 0 },
  };
}
const STAGE_NAME = Object.fromEntries(STAGES.map(([k, v]) => [k ?? 'null', v]));
const EMAIL_NAME = {
  'uid-1': 'UID · 1 (falta un paso)',
  'uid-2': 'UID · 2 (ayuda con el UID)',
  'uid-3': 'UID · 3 (lo que te espera)',
  'deposito-1': 'Depósito · 1',
  'deposito-2': 'Depósito · 2 (academia y VIP)',
  'deposito-3': 'Depósito · 3 (último paso)',
  'operar-1': 'Operar · 1 (te queda una operación)',
  'operar-2': 'Operar · 2 (con la estrategia)',
  'operar-3': 'Operar · 3 (indicadores bloqueados)',
  'inactivo-1': 'Inactivo · 1 (30 días)',
  'inactivo-2': 'Inactivo · 2 (vuelve con la estrategia)',
  'inactivo-3': 'Inactivo · 3 (¿seguimos contando contigo?)',
  'activo-1': 'Todo desbloqueado',
};

// Día de Madrid anterior a `now` y su rango en ms.
export function reportDay(now) {
  const today = madridDay(now);
  let t = now - DAY;
  while (madridDay(t) === today) t -= 3_600_000;
  const day = madridDay(t);
  return { day, inDay: (v) => Boolean(v) && madridDay(Date.parse(v)) === day };
}

const sum = (o, prefix) => Object.entries(o).reduce((a, [k, n]) => (k.startsWith(prefix) ? a + n : a), 0);
const pick = (o, prefix) =>
  Object.entries(o)
    .filter(([k]) => k.startsWith(prefix))
    .map(([k, n]) => [k.slice(prefix.length), n])
    .sort((a, b) => b[1] - a[1]);

// ¿El UID es de un referido de XZ TRADERS? Con la comprobación de ahora
// (uidChecks, de sendReport) o, si no la hay, con la de la tarea de correos.
const UID_STATE = {
  ok: '✓ Validado',
  deposito: '✓ Validado · con depósito',
  not_registered: '✗ No es referido',
  not_direct: '✗ Referido de otro',
  unknown: 'Sin comprobar',
};
export function uidState(account, live) {
  if (live?.stats) {
    if (live.stats.pending) return UID_STATE[live.stats.pending] ? live.stats.pending : 'not_registered';
    return live.stats.deposited ? 'deposito' : 'ok';
  }
  if (!account.mail_stage) return 'unknown';
  if (account.mail_stage === 'uid') return 'not_registered';
  return account.mail_stage === 'deposito' ? 'ok' : 'deposito';
}

// El día de Madrid de `now` (hoy, hasta ahora): para las estadísticas en directo.
export function todayRange(now) {
  const day = madridDay(now);
  return { day, inDay: (v) => Boolean(v) && madridDay(Date.parse(v)) === day };
}

// Junta los datos del informe (sin HTML: así se puede probar). `range`: el
// día que se cuenta (por defecto, ayer; las estadísticas en directo, hoy).
export function buildReport({ accounts, stats, week = [], now, cashback = [], uidChecks = {}, range = null, money = null, market = null, volume = null }) {
  const { day, inDay } = range || reportDay(now);
  const members = accounts.filter((a) => a.verified && !a.master);
  const s = stats || {};
  const byStage = Object.fromEntries(STAGES.map(([k]) => [k ?? 'null', 0]));
  for (const a of members) byStage[a.mail_stage ?? 'null'] = (byStage[a.mail_stage ?? 'null'] || 0) + 1;
  const byExchange = {};
  for (const a of members) byExchange[EXCHANGES[a.exchange] || a.exchange] = (byExchange[EXCHANGES[a.exchange] || a.exchange] || 0) + 1;

  const deposited = members.filter((a) => ['operar', 'activo', 'inactivo'].includes(a.mail_stage));
  const changes = members.filter((a) => a.mail_stage_prev && inDay(a.mail_changed_at));
  const newDeposits = changes.filter((a) => ['uid', 'deposito'].includes(a.mail_stage_prev) && ['operar', 'activo'].includes(a.mail_stage));
  const firstTrades = changes.filter((a) => ['uid', 'deposito', 'operar'].includes(a.mail_stage_prev) && a.mail_stage === 'activo');
  const registered = accounts.filter((a) => inDay(a.created_at) && !a.master).map((a) => ({ ...a, uidState: uidState(a, uidChecks[a.id]) }));
  const inactive = members
    .filter((a) => a.mail_stage === 'inactivo')
    .map((a) => ({ ...a, days: Math.floor((now - Date.parse(a.mail_stage_at)) / DAY) + 30 }))
    .sort((a, b) => a.days - b.days);

  const emailsAuto = sum(s, 'emails:auto:');
  const emailsTotal = emailsAuto + (s['emails:verificacion'] || 0) + (s['emails:reset'] || 0);
  const weekTotals = (key) => week.reduce((a, d) => a + (d[key] || 0), 0);

  // Salud de las tareas automáticas: lo que hay que mirar.
  const alerts = [];
  if (!s['correos:pasadas']) alerts.push('La revisión diaria de correos no se ejecutó ayer (correos-cron). Mira los registros de Netlify.');
  if (s['correos:errores']) alerts.push(`La revisión de correos no pudo comprobar ${s['correos:errores']} cuenta(s) con el exchange.`);
  if (s['correos:pendientes']) alerts.push(`No dio tiempo a revisar ${s['correos:pendientes']} cuenta(s): se revisan primero hoy. Si se repite, hay que pasarla más veces al día.`);
  if (s['errores:resend']) alerts.push(`Resend no envió ${s['errores:resend']} email(s).`);
  if (s['emails:fallo']) alerts.push(`${s['emails:fallo']} email(s) de la web (verificación, contraseña…) no se pudieron enviar: mira los registros (evento email_fallo).`);
  if (s['errores:web']) alerts.push(`La web tuvo ${s['errores:web']} error(es) de JavaScript en el navegador de los socios (evento web_error).`);
  if (day >= VIGILANCIA_DESDE && !s['vigilancia:pasadas']) alerts.push('La vigilancia de cada hora (vigilancia-cron) no se ejecutó ayer. Mira los registros de Netlify.');
  if (s['vigilancia:caidas']) alerts.push(`La vigilancia vio ${s['vigilancia:caidas']} vez/veces algo caído (web, API, base de datos o correo): mira los registros (evento salud_alerta).`);
  if (s['errores:api']) alerts.push(`La API devolvió ${s['errores:api']} error(es) del servidor: ${pick(s, 'errores:api:').map(([k, n]) => `${k} (${n})`).join(', ') || 'ver registros'}.`);
  if (s['errores:inesperado']) alerts.push(`${s['errores:inesperado']} error(es) inesperado(s) en la API: mira los registros (evento api_inesperado).`);
  if (emailsTotal >= RESEND_DAILY_LIMIT * 0.8) alerts.push(`Se enviaron ${emailsTotal} emails: cerca del límite gratis de Resend (${RESEND_DAILY_LIMIT} al día).`);
  // Sin revisar hace más de 2 días. Los recién llegados cuentan desde que se
  // registraron: quien se apunta después de la revisión de las 17:07 aún no
  // ha tenido su primera revisión, y eso no es un fallo.
  const lastCheck = (a) => Date.parse(a.mail_checked_at || a.verified_at || a.created_at);
  const unchecked = members.filter((a) => !(now - lastCheck(a) <= 2 * DAY)).length;
  if (unchecked && s['correos:pasadas']) alerts.push(`${unchecked} socio(s) llevan más de 2 días sin revisar.`);

  if (money && (money.fallos || money.sinTiempo)) alerts.push(`No se pudo leer el dinero de ${money.fallos + money.sinTiempo} socio(s) en el exchange: sus depósitos y su saldo faltan en este informe.`);

  const cb = cashbackSummary(cashback);
  const cbDay = cashback.filter((a) => !a.master && a.exchange === 'lbank' && a.cb_estado && inDay(a.cb_solicitado_at)).length;
  return {
    day,
    alerts,
    cashback: { ...cb, ayer: cbDay },
    members: members.length,
    unverified: accounts.filter((a) => !a.verified).length,
    optout: members.filter((a) => a.mail_optout).length,
    byStage,
    byExchange,
    deposited: deposited.length,
    traded: members.filter((a) => ['activo', 'inactivo'].includes(a.mail_stage)).length,
    registered,
    verifiedToday: accounts.filter((a) => inDay(a.verified_at) && !a.master).length,
    logins: accounts.filter((a) => inDay(a.last_login) && !a.master).length,
    changes,
    newDeposits,
    firstTrades,
    inactive,
    // Telegram que dieron los socios (opcional; solo para el dueño). Alias primero.
    telegram: members.filter((a) => a.telegram).sort((x, y) => (x.alias || x.email).localeCompare(y.alias || y.email, 'es')),
    emails: { total: emailsTotal, verificacion: s['emails:verificacion'] || 0, reset: s['emails:reset'] || 0, auto: pick(s, 'emails:auto:') },
    bajas: s.bajas || 0,
    visits: {
      paginas: s['visitas:paginas'] || 0,
      entradas: s['visitas:entradas'] || 0,
      publicas: s['visitas:publicas'] || 0,
      socios: s['visitas:socios'] || 0,
      top: pick(s, 'pagina:').slice(0, 10),
      semana: { paginas: weekTotals('visitas:paginas'), entradas: weekTotals('visitas:entradas'), registros: weekTotals('registros'), emails: week.reduce((a, d) => a + sum(d, 'emails:auto:') + (d['emails:verificacion'] || 0) + (d['emails:reset'] || 0), 0) },
    },
    job: { revisadas: s['correos:revisadas'] || 0, pasadas: s['correos:pasadas'] || 0 },
    // Registro guiado (/empezar/): cuántos llegaron a cada paso ayer.
    funnel: FUNNEL.map(([k, name]) => [name, s[`embudo:${k}`] || 0]),
    embudo: funnelReport(s, week),
    counts: { registros: s.registros || 0, verificaciones: s.verificaciones || 0, entradas: s['entradas:cuenta'] || 0 },
    money,
    resultados: money ? estimateResults(money, traders(volume, day, now)) : null,
    market,
    volume: volumeOfDay(volume, members, day),
  };
}

// Quién operó desde el informe anterior: volumen de futuros ayer u hoy.
function traders(vol, day, now) {
  if (!vol?.ok) return null;
  const set = new Set();
  const today = madridDay(now);
  for (const [id, v] of vol.byId) if ((v?.perDay?.[day] || 0) + (v?.perDay?.[today] || 0) > 0) set.add(id);
  return set;
}

// Volumen de futuros de ayer de los socios (LBANK y BingX, del historial que
// pone al día la tarea de cada hora): total y los que más.
function volumeOfDay(vol, members, day) {
  if (!vol?.ok) return null;
  const rows = members
    .map((a) => ({ ...a, vol: Math.round(vol.byId.get(a.id)?.perDay?.[day] || 0) }))
    .filter((a) => a.vol > 0)
    .sort((x, y) => y.vol - x.vol);
  return { total: rows.reduce((n, a) => n + a.vol, 0), operaron: rows.length, top: rows.slice(0, 5) };
}

// ---------- Email

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n) => new Intl.NumberFormat('es-ES').format(n || 0);
const dateEs = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const ex = (a) => EXCHANGES[a.exchange] || a.exchange;
const MAX_ROWS = 40;

// El embudo del registro guiado en el email: qué exchange eligen, cada paso
// (total, por exchange y el % que sigue), dónde se queda más gente, por qué
// no pudieron crear la cuenta y cuántos volvieron para seguir.
const pct = (n) => (n == null ? '—' : `${n} %`);
export function funnelText(e) {
  if (!e.stuck) return 'Nadie se quedó a medias.';
  return `Donde más gente se queda: entre «${e.stuck.from.replace(/^↳ /, '')}» y «${e.stuck.to.replace(/^↳ /, '')}» (${e.stuck.lost} de ${e.stuck.of} no siguieron).`;
}
// La tabla de pasos: el nombre puede ocupar dos líneas (sin cortar palabras)
// y los números no se parten («100 %»), para que quepa en el móvil.
function funnelTable(e) {
  const noEx = ['bienvenida', 'exchange'];
  const head = ['Paso', 'Ayer', 'LBANK', 'BingX', 'Sigue'];
  const th = (h, i) => `<td style="padding:6px 0 6px ${i ? '8px' : '0'};border-bottom:1px solid #2a2a34;color:#8c8c98;font-weight:600;white-space:nowrap;${i ? 'text-align:right;' : ''}">${esc(h)}</td>`;
  const td = (c, i) => `<td style="padding:7px 0 7px ${i ? '8px' : '0'};border-bottom:1px solid #1c1c24;color:${i ? '#b4b4c0' : '#e4e4ec'};${i ? 'text-align:right;white-space:nowrap;' : ''}">${esc(c)}</td>`;
  const rows = e.rows.map((x) => [x.name, fmt(x.total), noEx.includes(x.key) ? '—' : fmt(x.lbank), noEx.includes(x.key) ? '—' : fmt(x.bingx), pct(x.sigue)]);
  return `<tr><td style="padding:0 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;line-height:1.4">
<tr>${head.map(th).join('')}</tr>
${rows.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('\n')}</table></td></tr>`;
}
function funnelHtml(e, { kpis, table }) {
  const by = (key) => e.rows.find((x) => x.key === key);
  const [lbank, bingx] = e.exchanges;
  const chose = lbank[1] + bingx[1];
  const share = (n) => (chose ? `${Math.round((n / chose) * 100)} % de los que eligieron` : 'nadie eligió todavía');
  const note = (t, color = '#686874') => `<tr><td style="padding:8px 28px 0;font-size:12.5px;line-height:1.55;color:${color}">${esc(t)}</td></tr>`;
  return [
    kpis([
      ['Eligieron LBANK', fmt(lbank[1]), share(lbank[1])],
      ['Eligieron BingX', fmt(bingx[1]), share(bingx[1])],
      ['Crearon cuenta', fmt(by('enviado').total), `${fmt(by('enviado').semana)} en 7 días`],
    ]),
    funnelTable(e),
    e.stuck ? note(funnelText(e), '#f3c98b') : '',
    e.errors.length ? `<tr><td style="padding:16px 28px 6px;font-size:13px;font-weight:600;color:#e4e4ec">Por qué no pudieron crear la cuenta</td></tr>${table(['Error', 'Veces'], e.errors.map(([n, k]) => [n, fmt(k)]))}` : '',
    note(`Volvieron para seguir donde lo dejaron: ${fmt(e.vuelven.total)} (LBANK ${fmt(e.vuelven.lbank)} · BingX ${fmt(e.vuelven.bingx)}).`),
    note('Cada paso cuenta una vez por visita. «Sigue»: el % que pasó del paso anterior (los ↳, del de elegir exchange). «Confirmaron el email» incluye también las altas desde /acceso/. Los últimos 7 días, en la administración.'),
  ].join('\n');
}

export function reportEmail(r, { site = 'https://xztraders.com' } = {}) {
  const font = "font-family:'Geist','Inter',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const h2 = (t) => `<tr><td style="padding:28px 28px 8px;font-size:13px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#a99dff">${esc(t)}</td></tr>`;
  const kpis = (items) =>
    `<tr><td style="padding:4px 22px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${items
      .map(([label, value, note]) => `<td width="${Math.floor(100 / items.length)}%" valign="top" style="padding:6px"><div style="padding:14px 14px 12px;border:1px solid #23232c;border-radius:12px;background:#121218"><div style="font-size:12px;color:#8c8c98">${esc(label)}</div><div style="padding-top:6px;font-size:24px;font-weight:700;color:#ffffff">${esc(value)}</div>${note ? `<div style="padding-top:4px;font-size:11.5px;color:#686874">${esc(note)}</div>` : ''}</div></td>`)
      .join('')}</tr></table></td></tr>`;
  const table = (head, rows, empty = 'Nada ayer.') => {
    if (!rows.length) return `<tr><td style="padding:0 28px;font-size:14px;color:#686874">${esc(empty)}</td></tr>`;
    const more = rows.length > MAX_ROWS ? `<tr><td colspan="${head.length}" style="padding:8px 0;font-size:12px;color:#686874">… y ${rows.length - MAX_ROWS} más.</td></tr>` : '';
    return `<tr><td style="padding:0 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;line-height:1.45">
<tr>${head.map((h, i) => `<td style="padding:6px 0;border-bottom:1px solid #2a2a34;color:#8c8c98;font-weight:600;${i ? 'text-align:right;' : ''}">${esc(h)}</td>`).join('')}</tr>
${rows
  .slice(0, MAX_ROWS)
  .map((row) => `<tr>${row.map((c, i) => `<td style="padding:7px 0;border-bottom:1px solid #1c1c24;color:${i ? '#b4b4c0' : '#e4e4ec'};${i ? 'text-align:right;padding-left:10px;' : 'word-break:break-all;'}">${esc(c)}</td>`).join('')}</tr>`)
  .join('\n')}${more}</table></td></tr>`;
  };

  const alerts = r.alerts.length
    ? `<tr><td style="padding:22px 28px 0"><div style="padding:14px 16px;border:1px solid #5c3b1e;border-radius:12px;background:#1d140b;font-size:13.5px;line-height:1.6;color:#f3c98b"><b style="color:#ffb35c">Revisar:</b><br>${r.alerts.map((a) => `• ${esc(a)}`).join('<br>')}</div></td></tr>`
    : `<tr><td style="padding:22px 28px 0"><div style="padding:12px 16px;border:1px solid #1f4a33;border-radius:12px;background:#0b1a12;font-size:13.5px;color:#8fe0b0">✓ Todo en orden: las tareas automáticas funcionaron y no hubo errores.</div></td></tr>`;

  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>Informe diario XZ TRADERS</title></head>
<body style="margin:0;padding:0;background:#000000;${font};color:#f5f5f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#000000"><tr><td align="center" style="padding:28px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background:#0f0f14;border:1px solid #23232c;border-radius:18px">
<tr><td style="padding:26px 28px 0"><img src="${site}/assets/img/email-logo-2.png" width="180" height="41" alt="XZ TRADERS" style="display:block;border:0;width:180px;height:41px"></td></tr>
<tr><td style="padding:18px 28px 0;font-size:24px;font-weight:700;color:#ffffff">Informe diario</td></tr>
<tr><td style="padding:4px 28px 0;font-size:14px;color:#8c8c98">${esc(dateEs(r.day))} · hora de Madrid</td></tr>
${alerts}
${h2('Socios')}
${kpis([
  ['Socios', fmt(r.members), `${fmt(r.unverified)} sin confirmar email`],
  ['Registros ayer', fmt(r.registered.length), `${fmt(r.verifiedToday)} confirmaron · ${fmt(r.registered.filter((a) => ['ok', 'deposito'].includes(a.uidState)).length)} UID validados`],
  ['Entraron ayer', fmt(r.logins), 'socios distintos'],
])}
${kpis([
  ['Han depositado', fmt(r.deposited), `${fmt(r.newDeposits.length)} nuevos ayer`],
  ['Han operado', fmt(r.traded), `${fmt(r.firstTrades.length)} primera vez ayer`],
  ['Inactivos', fmt(r.byStage.inactivo), '30+ días sin operar'],
])}
${moneyHtml(r, { h2, kpis, table })}
${h2('Solicitudes de cashback')}
${kpis([
  ['Pendientes', fmt(r.cashback.pendientes), r.cashback.pendientes ? 'por aprobar: Excel adjunto' : 'nada por aprobar'],
  ['Nuevas ayer', fmt(r.cashback.ayer), 'solicitudes'],
  ['Aprobados', fmt(r.cashback.aprobados), `${fmt(r.cashback.rechazados)} rechazados`],
])}
<tr><td style="padding:8px 28px 0;font-size:12.5px;line-height:1.55;color:#8c8c98">${r.cashback.total ? 'En el Excel adjunto: UID, email, depósito y volumen de cada socio. Apruébalos en <a href="https://xztraders.com/socios/admin/#cashback" style="color:#a99dff">la administración</a> después de darlos de alta en LBANK.' : 'Aún no hay solicitudes.'}</td></tr>
${h2('Socios por fase')}
${table(
  ['Fase', 'Socios'],
  STAGES.map(([k, name]) => [name, fmt(r.byStage[k ?? 'null'])]),
)}
${table(['Exchange', 'Socios'], Object.entries(r.byExchange).map(([k, n]) => [k, fmt(n)]), 'Sin socios todavía.')}
${h2('Cambios de fase ayer')}
${table(['Socio', 'De → a'], r.changes.map((a) => [who(a), `${STAGE_NAME[a.mail_stage_prev] || a.mail_stage_prev} → ${STAGE_NAME[a.mail_stage] || a.mail_stage}`]))}
${h2('Registros ayer')}
${table(['Email · UID', 'Email confirmado', 'UID'], r.registered.map((a) => [who(a), a.verified ? 'Sí' : 'No', UID_STATE[a.uidState]]))}
<tr><td style="padding:8px 28px 0;font-size:12px;color:#686874">UID comprobado con el exchange al hacer el informe. «No es referido»: esa cuenta no se creó con tu enlace.</td></tr>
${h2('Inactivos (30+ días sin operar)')}
${table(['Socio', 'Días sin operar'], r.inactive.map((a) => [who(a), fmt(a.days)]), 'Ningún socio inactivo.')}
${telegramHtml(r, h2)}
${h2('Emails enviados ayer')}
${kpis([
  ['Total', fmt(r.emails.total), `límite gratis: ${RESEND_DAILY_LIMIT}/día`],
  ['Automáticos', fmt(r.emails.auto.reduce((a, [, n]) => a + n, 0)), `${fmt(r.job.revisadas)} socios revisados`],
  ['Bajas', fmt(r.bajas), `${fmt(r.optout)} dados de baja en total`],
])}
${table(
  ['Email', 'Enviados'],
  [['Confirmar email', fmt(r.emails.verificacion)], ['Cambiar contraseña', fmt(r.emails.reset)], ...r.emails.auto.map(([k, n]) => [EMAIL_NAME[k] || k, fmt(n)])],
)}
${h2('Registro guiado ayer (/empezar/)')}
${funnelHtml(r.embudo, { kpis, table })}
${marketHtml(r.market, { h2, kpis, table })}
${h2('Visitas ayer')}
${kpis([
  ['Visitas', fmt(r.visits.entradas), 'llegadas desde fuera'],
  ['Páginas vistas', fmt(r.visits.paginas), `${fmt(r.visits.publicas)} web · ${fmt(r.visits.socios)} socios`],
  ['Últimos 7 días', fmt(r.visits.semana.entradas), `${fmt(r.visits.semana.paginas)} páginas · ${fmt(r.visits.semana.registros)} registros`],
])}
${table(['Página', 'Vistas'], r.visits.top.map(([p, n]) => [p, fmt(n)]), 'Sin visitas registradas.')}
<tr><td style="padding:26px 28px 26px;font-size:11.5px;line-height:1.6;color:#55555f">Visitas contadas sin cookies (solo la página y el día; los bots no cuentan). Las fases salen de la revisión diaria con el exchange (17:07 de Madrid). La cuenta master no cuenta. Informe automático de xztraders.com: lo explica docs/OPERACIONES.md.</td></tr>
</table></td></tr></table></body></html>`;

  const lines = [
    `Informe diario XZ TRADERS · ${dateEs(r.day)}`,
    r.alerts.length ? `REVISAR:\n${r.alerts.map((a) => `- ${a}`).join('\n')}` : 'Todo en orden.',
    `Socios: ${r.members} (${r.unverified} sin confirmar) · registros ayer: ${r.registered.length} · entraron: ${r.logins}`,
    `Han depositado: ${r.deposited} (+${r.newDeposits.length}) · han operado: ${r.traded} (+${r.firstTrades.length}) · inactivos: ${r.byStage.inactivo}`,
    `Fases: ${STAGES.map(([k, n]) => `${n}: ${r.byStage[k ?? 'null']}`).join(' · ')}`,
    `Emails: ${r.emails.total} (verificación ${r.emails.verificacion}, contraseña ${r.emails.reset}, automáticos ${r.emails.auto.map(([k, n]) => `${k}: ${n}`).join(', ') || '0'}) · bajas: ${r.bajas}`,
    `Registro guiado: eligieron LBANK ${r.embudo.exchanges[0][1]} · BingX ${r.embudo.exchanges[1][1]} · ${r.embudo.rows.map((x) => `${x.name.replace(/^↳ /, '')}: ${x.total}`).join(' · ')}`,
    funnelText(r.embudo),
    r.embudo.errors.length ? `Errores al crear la cuenta: ${r.embudo.errors.map(([n, k]) => `${n} (${k})`).join(', ')}` : null,
    `Cashback: ${r.cashback.pendientes} pendientes (${r.cashback.ayer} nuevas ayer) · ${r.cashback.aprobados} aprobados · ${r.cashback.rechazados} rechazados`,
    `Visitas: ${r.visits.entradas} · páginas vistas: ${r.visits.paginas} (web ${r.visits.publicas}, socios ${r.visits.socios})`,
    ...moneyText(r),
    `Telegram de los socios: ${(r.telegram || []).length} de ${r.members}${(r.telegram || []).length ? ` (${r.telegram.map((a) => `${a.alias || a.email}: ${a.telegram}`).join(', ')})` : ''}`,
    marketText(r.market),
  ].filter((l) => l != null);
  const tag = [
    r.registered.length && `${r.registered.length} registro${r.registered.length === 1 ? '' : 's'}`,
    r.newDeposits.length && `${r.newDeposits.length} depósito${r.newDeposits.length === 1 ? '' : 's'}`,
    bigDeposits(r).length && `💰 ${bigDeposits(r).length} depósito${bigDeposits(r).length === 1 ? '' : 's'} grande${bigDeposits(r).length === 1 ? '' : 's'}`,
    liquidations(r).length && `⚠️ ${liquidations(r).length} posible${liquidations(r).length === 1 ? '' : 's'} liquidaci${liquidations(r).length === 1 ? 'ón' : 'ones'}`,
    r.resultados?.perdidas?.length && `📉 ${r.resultados.perdidas.length} perdi${r.resultados.perdidas.length === 1 ? 'ó' : 'eron'} dinero`,
    r.cashback?.pendientes && `${r.cashback.pendientes} cashback por aprobar`,
  ]
    .filter(Boolean)
    .join(' · ');
  const shortDay = new Date(`${r.day}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return {
    subject: `${r.alerts.length ? '⚠️ ' : ''}Informe XZ TRADERS · ${shortDay}${tag ? ` · ${tag}` : ''}`,
    html,
    text: lines.join('\n\n'),
  };
}

// ---------- Dinero de los socios y mercado de ayer (secciones del email)

const usd = (n) => `${fmt(Math.round(n || 0))} USDT`;
// Cada socio en el informe: alias, email, Telegram (si lo dio) y exchange + UID.
const who = (a) => `${a.alias ? `${a.alias} · ` : ''}${a.email}${a.telegram ? ` · ${a.telegram}` : ''} · ${ex(a)} ${a.uid}`;
const bigDeposits = (r) => (r.money?.depositos || []).filter((d) => d.grande);
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(Math.round(n)))}`;

const liquidations = (r) => (r.resultados?.perdidas || []).filter((p) => p.liquidacion);
const sumOf = (list) => list.reduce((n, x) => n + x.resultado, 0);

function moneyHtml(r, { h2, kpis, table }) {
  const m = r.money;
  const v = r.volume;
  const res = r.resultados;
  let out = h2('Dinero de los socios ayer');
  if (!m) return `${out}<tr><td style="padding:0 28px;font-size:14px;color:#686874">Hoy no se pudo mirar con los exchanges.</td></tr>${volumeHtml(v, table)}`;
  const first = m.total.antes == null;
  out += kpis([
    ['Perdieron dinero', first ? '—' : fmt(res.perdidas.length), first ? 'desde mañana' : res.perdidas.length ? `${signed(sumOf(res.perdidas))} USDT en total` : 'nadie, que se vea'],
    ['Posibles liquidaciones', first ? '—' : fmt(liquidations(r).length), `perder el ${Math.round(MONEY.liquidationShare * 100)} % o más`],
    ['Ganaron dinero', first ? '—' : fmt(res.ganancias.length), res.ganancias.length ? `${signed(sumOf(res.ganancias))} USDT en total` : 'operando'],
  ]);
  const stable = m.depositos.filter((d) => ['USDT', 'USDC'].includes(d.asset));
  out += kpis([
    ['Depósitos ayer', fmt(m.depositos.length), `${usd(stable.reduce((n, d) => n + d.amount, 0))} · ${fmt(bigDeposits(r).length)} grande${bigDeposits(r).length === 1 ? '' : 's'}`],
    ['Saldo de los socios (USDT)', fmt(Math.round(m.total.ahora)), first ? 'se compara desde mañana' : `${signed(m.total.ahoraComparable - m.total.antes)} desde el informe anterior`],
  ]);
  out += kpis([
    ['Vol. Trading ayer', v ? fmt(v.total) : '—', v ? `${fmt(v.operaron)} socios operaron` : 'sin datos de volumen'],
    ['Socios mirados', fmt(m.leidos), m.fallos || m.sinTiempo ? `${fmt(m.fallos + m.sinTiempo)} sin leer` : 'todos bien'],
  ]);
  out += monthHtml(r, { h2, kpis, table });
  if (res?.perdidas.length) {
    out += `<tr><td style="padding:14px 28px 6px;font-size:13px;font-weight:600;color:#f3c98b">Perdieron dinero operando (estimado)</td></tr>`;
    out += table(['Socio · saldo antes → ahora', 'Resultado'], res.perdidas.map((p) => [`${p.liquidacion ? '⚠️ POSIBLE LIQUIDACIÓN · ' : ''}${who(p)} · saldo ${fmt(p.antes)} → ${fmt(p.ahora)}${p.depositado ? ` (+${fmt(p.depositado)} dep.)` : ''}`, `${signed(p.resultado)} USDT${p.incierto ? ' (o retirada)' : ''}`]));
    if (res.perdidas.some((p) => p.incierto)) out += `<tr><td style="padding:6px 28px 0;font-size:12.5px;color:#f3c98b">Hoy no se pudo saber quién operó: cada bajada puede ser una pérdida o una retirada.</td></tr>`;
  }
  if (res?.ganancias.length) {
    out += `<tr><td style="padding:14px 28px 6px;font-size:13px;font-weight:600;color:#8fe0b0">Ganaron dinero operando (estimado)</td></tr>`;
    out += table(['Socio', 'Resultado'], res.ganancias.map((p) => [who(p), `${signed(p.resultado)} USDT`]));
  }
  if (res?.retiradas.length) {
    out += `<tr><td style="padding:14px 28px 6px;font-size:13px;font-weight:600;color:#e4e4ec">Bajó el saldo sin operar (posible retirada)</td></tr>`;
    out += table(['Socio', 'Saldo antes → ahora'], res.retiradas.map((p) => [who(p), `${fmt(p.antes)} → ${fmt(p.ahora)}${p.depositado ? ` (+${fmt(p.depositado)} dep.)` : ''} · ${signed(p.resultado)}`]));
  }
  out += `<tr><td style="padding:14px 28px 6px;font-size:13px;font-weight:600;color:#e4e4ec">Depósitos de ayer</td></tr>`;
  out += table(['Socio', 'Cantidad'], m.depositos.map((d) => [`${d.grande ? '💰 ' : ''}${who(d)}`, `${fmt(d.amount)} ${d.asset}`]), 'Ningún depósito ayer.');
  if (m.fallos || m.sinTiempo) out += `<tr><td style="padding:8px 28px 0;font-size:12.5px;color:#f3c98b">${fmt(m.fallos + m.sinTiempo)} socio(s) sin leer: no salen hoy.</td></tr>`;
  out += volumeHtml(v, table);
  out += `<tr><td style="padding:8px 28px 0;font-size:12px;line-height:1.55;color:#686874">Estimado: LBANK y BingX no dan por la API las ganancias, las pérdidas, las liquidaciones ni las retiradas de tus socios. Se calcula con su saldo (spot + futuros en LBANK, el de BingX) de este informe y del anterior, menos lo que depositaron entre medias, en los que operaron. Si además retiraron, la pérdida sale más grande de lo que fue. «Posible liquidación»: perdió el ${Math.round(MONEY.liquidationShare * 100)} % o más de su saldo.</td></tr>`;
  return out;
}

const monthName = (mes) => new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: 'UTC' }).format(new Date(`${mes}-15T12:00:00Z`));
const lost = (n) => (n ? `≈ −${fmt(Math.round(n))} USDT` : '0 USDT');

// Liquidaciones estimadas: las de ayer, el acumulado del mes y día a día.
function monthHtml(r, { kpis, table }) {
  const mk = r.mes;
  const res = r.resultados;
  const first = r.money?.total?.antes == null;
  const liq = first || !res ? null : liquidations(r);
  const name = mk ? monthName(mk.mes) : '';
  let out = `<tr><td style="padding:18px 28px 6px;font-size:13px;font-weight:600;color:#f3c98b">⚠️ Liquidaciones estimadas</td></tr>`;
  out += kpis([
    ['Liquidaciones ayer', liq ? fmt(liq.length) : '—', liq ? lost(Math.abs(sumOf(liq))) : 'desde mañana'],
    [`Liquidaciones en ${name || 'el mes'}`, mk ? fmt(mk.total.liquidaciones) : '—', mk ? `${lost(mk.total.liquidado)} · ${fmt(mk.dias.length)} día${mk.dias.length === 1 ? '' : 's'} medido${mk.dias.length === 1 ? '' : 's'}` : 'sin datos'],
  ]);
  if (mk) out += `<tr><td style="padding:8px 28px 0;font-size:13px;color:#e4e4ec">Pérdidas en ${name} (con y sin liquidación): <b>${fmt(mk.total.perdidas)}</b> · ${lost(mk.total.perdido)}</td></tr>`;
  if (mk?.dias.length) {
    out += table(['Día', 'Liquidaciones', 'Perdido'], [...mk.dias].reverse().map((d) => [d.day.slice(8, 10) + '/' + d.day.slice(5, 7), fmt(d.liquidaciones), d.liquidado ? `−${fmt(Math.round(d.liquidado))} USDT` : '—']).concat([[`Total ${name}`, fmt(mk.total.liquidaciones), mk.total.liquidado ? `−${fmt(Math.round(mk.total.liquidado))} USDT` : '—']]));
    if (mk.dias[0].day.slice(8) !== '01') out += `<tr><td style="padding:6px 28px 0;font-size:12px;color:#686874">Se mide desde el ${Number(mk.dias[0].day.slice(8))} de ${name}: antes no se guardaba.</td></tr>`;
  }
  return out;
}

function volumeHtml(v, table) {
  if (!v?.top.length) return '';
  return `<tr><td style="padding:14px 28px 6px;font-size:13px;font-weight:600;color:#e4e4ec">Más volumen ayer</td></tr>${table(['Socio', 'Vol. Trading'], v.top.map((a) => [who(a), fmt(a.vol)]))}`;
}

function marketHtml(mk, { h2, kpis }) {
  if (!mk?.precios?.length) return '';
  return `${h2('Mercado ayer')}${kpis(mk.precios.map((p) => [p.coin, fmt(Math.round(p.close)), `${p.cambio > 0 ? '+' : ''}${String(p.cambio).replace('.', ',')} % · ${fmt(Math.round(p.low))}–${fmt(Math.round(p.high))}`]))}<tr><td style="padding:8px 28px 0;font-size:12px;color:#686874">Precio en OKX, día de Madrid: cierre, cambio del día, mínimo y máximo.</td></tr>`;
}

// Telegram de los socios: todos los que lo dieron, con enlace para escribirles.
function telegramHtml(r, h2) {
  const list = r.telegram || [];
  let out = `${h2('Telegram de los socios')}<tr><td style="padding:0 28px 6px;font-size:13px;color:#8c8c98">${esc(`${fmt(list.length)} de ${fmt(r.members)} socios lo han dado. Solo lo ves tú: no sale en la web.`)}</td></tr>`;
  if (!list.length) return `${out}<tr><td style="padding:0 28px;font-size:14px;color:#686874">Todavía nadie.</td></tr>`;
  const rows = list
    .slice(0, MAX_ROWS)
    .map((a) => `<tr><td style="padding:7px 0;border-bottom:1px solid #1c1c24;color:#e4e4ec;word-break:break-all">${esc(`${a.alias ? `${a.alias} · ` : ''}${a.email} · ${ex(a)} ${a.uid}`)}</td><td style="padding:7px 0 7px 10px;border-bottom:1px solid #1c1c24;text-align:right;white-space:nowrap"><a href="https://t.me/${encodeURIComponent(a.telegram.slice(1))}" style="color:#7cc4ff;text-decoration:none">${esc(a.telegram)}</a></td></tr>`)
    .join('\n');
  const more = list.length > MAX_ROWS ? `<tr><td colspan="2" style="padding:8px 0;font-size:12px;color:#686874">… y ${list.length - MAX_ROWS} más (todos en la administración → Socios).</td></tr>` : '';
  out += `<tr><td style="padding:0 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;line-height:1.45"><tr><td style="padding:6px 0;border-bottom:1px solid #2a2a34;color:#8c8c98;font-weight:600">Socio</td><td style="padding:6px 0;border-bottom:1px solid #2a2a34;color:#8c8c98;font-weight:600;text-align:right">Telegram</td></tr>\n${rows}${more}</table></td></tr>`;
  return out;
}

function moneyText(r) {
  const m = r.money;
  if (!m) return ['Dinero de los socios: no se pudo mirar con los exchanges.'];
  const res = r.resultados;
  const name = (x) => `${x.alias || x.email}${x.telegram ? ` (${x.telegram})` : ''}`;
  return [
    r.mes ? `Liquidaciones estimadas: ayer ${r.money.total.antes == null || !res ? '—' : liquidations(r).length} · en ${monthName(r.mes.mes)} ${r.mes.total.liquidaciones} (−${Math.round(r.mes.total.liquidado)} USDT, ${r.mes.dias.length} días medidos)` : null,
    res?.perdidas.length ? `Perdieron dinero operando (estimado): ${res.perdidas.map((p) => `${p.liquidacion ? 'POSIBLE LIQUIDACIÓN ' : ''}${name(p)}: ${p.resultado} USDT`).join(', ')}` : null,
    res?.ganancias.length ? `Ganaron (estimado): ${res.ganancias.map((p) => `${name(p)}: +${p.resultado} USDT`).join(', ')}` : null,
    res?.retiradas.length ? `Bajó el saldo sin operar (posible retirada): ${res.retiradas.map((p) => `${name(p)}: ${p.antes} → ${p.ahora}`).join(', ')}` : null,
    `Depósitos ayer: ${m.depositos.length}${m.depositos.length ? ` (${m.depositos.map((d) => `${d.grande ? 'GRANDE ' : ''}${name(d)}: ${d.amount} ${d.asset}`).join(', ')})` : ''} · saldo de los socios: ${Math.round(m.total.ahora)} USDT`,
    r.volume ? `Vol. Trading ayer: ${r.volume.total} (${r.volume.operaron} socios)` : null,
  ].filter(Boolean);
}

function marketText(mk) {
  if (!mk?.precios?.length) return null;
  return `Mercado ayer: ${mk.precios.map((x) => `${x.coin} ${Math.round(x.close)} (${x.cambio > 0 ? '+' : ''}${x.cambio} %)`).join(' · ')}`;
}

// Clave de la función de fondo (la lanza solo el cron).
export const reportJobKey = (env) => createHmac('sha256', String(env.SESSION_SECRET || '')).update('informe-job').digest('base64url');

// Pregunta al exchange por los UID de los registros de ayer (y de hoy, por si
// acaso), uno cada pauseMs por el límite de LBANK y con un tope de tiempo
// (va en la función de fondo informe-job.mjs). Lo que no dé tiempo sale con la tarea de correos.
export async function checkNewUids(all, { check, now, budgetMs = 60_000, pauseMs = 2_500, sleep = (t) => new Promise((r) => setTimeout(r, t)), clock = () => Date.now() }) {
  const out = {};
  if (!check) return out;
  const since = now - 2 * DAY - 3_600_000;
  const list = all.filter((a) => !a.master && Date.parse(a.created_at) >= since).slice(0, 12);
  const start = clock();
  for (const [i, a] of list.entries()) {
    if (clock() - start > budgetMs) break;
    if (i) await sleep(pauseMs);
    // Cada pregunta, como mucho lo que quede del tope: el informe sale siempre.
    const left = Math.max(1_000, budgetMs - (clock() - start));
    let timer;
    try {
      const c = await Promise.race([check(a), new Promise((_, no) => (timer = setTimeout(() => no(new Error('sin respuesta a tiempo')), left)))]);
      if (!c.error && c.result) out[a.id] = c.result;
    } catch (err) {
      log('aviso', 'informe_uid_sin_comprobar', { error: err.message });
    } finally {
      clearTimeout(timer);
    }
  }
  return out;
}

// Junta todo y lo manda (lo llama informe-job.mjs).
export async function sendReport({ env, accounts, stats, mailer, check = null, now = Date.now(), store = null, fetchImpl = null, sleep, clock }) {
  const { day } = reportDay(now);
  const days = [];
  for (let i = 0; i < 7; i++) days.push(madridDay(Date.parse(`${day}T12:00:00Z`) - i * DAY));
  const week = await Promise.all(days.map((d) => stats.day(d).catch((err) => (log('aviso', 'estadisticas_sin_leer', { dia: d, error: err.message }), {}))));
  // Solicitudes de cashback (src/solicitudes.js): si falla, el informe sale igual, sin el Excel.
  let cashback = [];
  try {
    cashback = accounts.cashbackList ? await accounts.cashbackList() : [];
  } catch (err) {
    log('aviso', 'informe_solicitudes_sin_leer', { error: err.message });
  }
  const all = await accounts.all();
  const uidChecks = await checkNewUids(all, { check, now });
  // Dinero de los socios, su volumen y el mercado de ayer: si algo falla, el informe sale igual.
  let money = null;
  let market = null;
  let volume = null;
  if (fetchImpl) {
    try {
      money = await memberMoney({ env, accounts: all, store, day, now, fetchImpl, ...(sleep ? { sleep } : {}), ...(clock ? { clock } : {}) });
    } catch (err) {
      log('aviso', 'informe_dinero_fallo', { error: err.message });
    }
    try {
      market = await marketDay(dayBounds(day), { fetchImpl });
    } catch (err) {
      log('aviso', 'informe_mercado_fallo', { error: err.message });
    }
  }
  if (store) {
    try {
      volume = await memberVolumes({ accounts: all, store, now });
    } catch (err) {
      log('aviso', 'informe_volumen_fallo', { error: err.message });
    }
  }
  const report = buildReport({ accounts: all, stats: week[0], week, now, cashback, uidChecks, money, market, volume });
  // Liquidaciones del mes: guarda el día (si hubo con qué comparar) y suma el mes.
  if (store) {
    try {
      const resumen = report.resultados && money?.total?.antes != null ? daySummary(report.resultados) : null;
      report.mes = await monthLiquidations({ store, day, resumen });
    } catch (err) {
      log('aviso', 'informe_mes_fallo', { error: err.message });
    }
  }
  // El Excel va siempre que haya alguna solicitud (pendientes y todas).
  const attachments = report.cashback.total ? [{ filename: `cashback-solicitudes-${madridDay(now)}.xlsx`, content: cashbackWorkbook(cashback).toString('base64') }] : [];
  await mailer({ to: env.REPORT_TO, ...reportEmail(report, { site: String(env.SITE_URL || 'https://xztraders.com').replace(/\/+$/, '') }), attachments });
  return report;
}

/* ---------- Estadísticas en directo (/socios/admin/#estadisticas, GET /api/admin/estadisticas)
   Lo mismo que el informe del email, del día que se pida: hoy (hasta ahora)
   o ayer. Sin comprobar los UID con el exchange (eso lo hace solo el email):
   el estado del UID sale de la última revisión de la tarea de correos. Las
   alertas de las tareas automáticas solo tienen sentido con el día cerrado
   (ayer). */
export const LIVE_DAYS = 14;

const person = (a) => ({ email: a.email, uid: a.uid, exchange: ex(a), at: a.created_at || null });

export async function liveStats({ accounts, stats, now = Date.now(), when = 'hoy' }) {
  const range = when === 'ayer' ? reportDay(now) : todayRange(now);
  const days = [];
  for (let i = 0; i < LIVE_DAYS; i++) days.push(madridDay(Date.parse(`${range.day}T12:00:00Z`) - i * DAY));
  const [series, all, cashback] = await Promise.all([
    Promise.all(days.map((d) => (stats ? stats.day(d).catch((err) => (log('aviso', 'estadisticas_sin_leer', { dia: d, error: err.message }), {})) : {}))),
    accounts.all(),
    accounts.cashbackList ? accounts.cashbackList().catch((err) => (log('aviso', 'informe_solicitudes_sin_leer', { error: err.message }), [])) : [],
  ]);
  const r = buildReport({ accounts: all, stats: series[0], week: series.slice(0, 7), now, cashback, range });
  const members = all.filter((a) => a.verified && !a.master);
  // Socios nuevos en los últimos 7 y 30 días (cuenta confirmada).
  const since = (n) => members.filter((a) => a.created_at && now - Date.parse(a.created_at) <= n * DAY).length;
  return {
    dia: r.day,
    cuando: when === 'ayer' ? 'ayer' : 'hoy',
    actualizado: now,
    alertas: when === 'ayer' ? r.alerts : [],
    totales: {
      socios: r.members,
      sinConfirmar: r.unverified,
      depositados: r.deposited,
      operaron: r.traded,
      bajasEmail: r.optout,
      nuevos7: since(7),
      nuevos30: since(30),
      fases: STAGES.map(([k, name]) => [name, r.byStage[k ?? 'null'] || 0]),
      exchanges: Object.entries(r.byExchange).sort((a, b) => b[1] - a[1]),
    },
    periodo: {
      registros: r.counts.registros,
      confirmados: r.verifiedToday,
      entradas: r.counts.entradas,
      conEntrada: r.logins,
      depositosNuevos: r.newDeposits.length,
      primerasOperaciones: r.firstTrades.length,
      cambiosFase: r.changes.length,
      bajas: r.bajas,
      solicitudesCashback: r.cashback.ayer,
    },
    visitas: { paginas: r.visits.paginas, entradas: r.visits.entradas, publicas: r.visits.publicas, socios: r.visits.socios, top: r.visits.top },
    embudo: r.funnel,
    // Más detalle del registro guiado: por exchange, % que sigue, errores y los últimos 7 días.
    embudoDetalle: { pasos: r.embudo.rows, atasco: funnelText(r.embudo), errores: r.embudo.errors, exchanges: r.embudo.exchanges, vuelven: r.embudo.vuelven },
    emails: { total: r.emails.total, verificacion: r.emails.verificacion, reset: r.emails.reset, auto: r.emails.auto.map(([k, n]) => [EMAIL_NAME[k] || k, n]) },
    cashback: { total: r.cashback.total, pendientes: r.cashback.pendientes, aprobados: r.cashback.aprobados, rechazados: r.cashback.rechazados },
    registrados: r.registered.map((a) => ({ ...person(a), confirmado: Boolean(a.verified), uidEstado: UID_STATE[a.uidState] || a.uidState })),
    depositos: r.newDeposits.map(person),
    primeras: r.firstTrades.map(person),
    // De más antiguo a más nuevo, para el gráfico.
    serie: days
      .map((d, i) => ({ dia: d, paginas: series[i]['visitas:paginas'] || 0, entradas: series[i]['visitas:entradas'] || 0, registros: series[i].registros || 0, confirmados: series[i].verificaciones || 0 }))
      .reverse(),
  };
}
