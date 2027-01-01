/* ==========================================================================
   API del área de socios. La función de Netlify (netlify/functions/api.mjs)
   solo llama aquí. La web está en GitHub Pages (otro dominio), así que
   responde con CORS a los orígenes de ALLOWED_ORIGINS.
     POST /api/login   { email, password } → entra con la cuenta (src/cuentas.js)
                       { uid } → solo la actualización del panel abierto (o sin registro activo)
     POST /api/registro, /api/verificar, /api/reenviar, /api/olvido, /api/restablecer
                       → cuentas de socio con email verificado (src/cuentas.js)
     GET  /api/me      → panel del token (Authorization: Bearer <token>)
     GET  /api/cashback      → estado de la solicitud de cashback (src/solicitudes.js)
     POST /api/cashback      → solicitar el cashback (queda «pendiente»)
     GET  /api/perfil  → alias, email, foto… de la cuenta (src/perfil.js)
     POST /api/perfil  { accion: 'alias' | 'foto' | 'clave', … } → cambia el perfil
     GET  /api/admin/estadisticas?dia=hoy|ayer → estadísticas en directo (src/informe.js, liveStats)
     GET  /api/admin/kickback?cambio=ms  → ¿el 10 % devuelto con tu código vale para todos? (src/kickback.js)
     GET  /api/admin/revenue?periodo=hoy|1|7|mes|30 → volumen y comisión de tus directos en LBANK y BingX (src/revenue.js)
     GET  /api/admin/exchange            → registros, volumen y comisiones del equipo en LBANK y BingX (src/afiliados.js)
     POST /api/admin/login { email, password } → sesión de administración (solo la cuenta master)
     GET  /api/admin/cashback → solicitudes de cashback (sesión de administración)
     POST /api/admin/cashback { id, estado } → aprobar, rechazar o volver a pendiente
   ========================================================================== */

import { adminPanel, panelRange } from './panel.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { LBankError } from './lbank.js';
import { checkMember, parseUid, readConfig } from './member.js';
import { DEFAULT_SESSION_HOURS, createSession, readBearer, readSession as readRawSession } from './session.js';
import { AccountsError, MAIL_GAP_MS, RESET_HOURS, VERIFY_HOURS, accountsEnabled, checkPassword, dummyCheck, hashPassword, newToken, normalizeEmail, passwordProblem, resendBatch, resendMailer, resetEmail, supabaseAccounts, tokenHash, validToken, verifyEmail } from './cuentas.js';
import { adminFailure, adminLocked, checkEmailLimits, checkLbankBudget, checkLoginLimits, recordFailedUid, resetLimits } from './limits.js';
import { buildProfile, depositLocked, exchangeOf, publicRank } from './tiers.js';
import { achievementContext, evaluateAchievements } from './logros.js';
import { DEMO_UID, demoStats, isDemoUid } from './demo.js';
import { HEATMAP_COINS, HEATMAP_RANGES, buildHeatmap, fetchMarket } from './heatmap.js';
import { academiaForMembers } from './academia.js';
import { BingXError, bingxConfig, checkBingxMember, hasBingx, parseBingxUid } from './bingx.js';
import { SCALPING_COINS, SCALPING_TFS, fetchCandles, scalpingView } from './scalping.js';
import { INTRADIA_COINS, INTRADIA_TFS, fetchIntradiaCandles, intradiaView } from './intradia.js';
import { COINS } from './monedas.js';
import { VELAS_MAX_PAGES, VELAS_TFS, okxBars } from './velas.js';
import { DIRECTO, fetchLive, watchUrl } from './directo.js';
import { RANKING, photoRef, rankingView } from './ranking.js';
import { NEWS_FEEDS, clearTranslations, fetchNews, translateNews } from './noticias.js';
import { getCalendar, resetCalendar } from './calendario.js';
import { loadCycle } from './ciclo.js';
import { fetchTopTraders } from './ballenas.js';
import { sampleEmails, unsubOk } from './correos.js';
import { isBot, madridDay, supabaseStats, track, visitPath } from './estadisticas.js';
import { clearLogs, flushLogs, log, loggedMailer } from './log.js';
import { lookupUid, receivedByDay, resetDevuelto } from './consulta.js';
import { liveStats } from './informe.js';
import { exchangeStats, resetAfiliados } from './afiliados.js';
import { kickbackCheck, resetKickback } from './kickback.js';
import { revenue, resetRevenue } from './revenue.js';
import { PROFILE_BODY_MAX, cleanAlias, cleanTelegram, parsePhoto, passwordChangedEmail, photoKey, photoUrl, profileOf } from './perfil.js';
import { CB_STATES, SNAPSHOT_EVERY_MS, adminRow, cashbackApprovedEmail, cashbackFrom, cashbackSnapshot, cashbackState } from './solicitudes.js';

// Resultados recientes por UID: evitan repetir llamadas a LBANK. Se guardan
// en Blobs (todas las instancias) y en memoria (por si Blobs falla).
// Con el historial a medio cargar (primera entrada), poco tiempo: la web lo
// vuelve a pedir al minuto para completarlo.
const CACHE_OK_MS = 4 * 60_000; // el panel pide cada 5 min; LBANK da las operaciones de hoy en 1–2 min
const CACHE_FAIL_MS = 30_000;
const CACHE_PARTIAL_MS = 30_000;

const resultByUid = new Map();

// Mapa de calor de liquidaciones: el mismo para todos, en memoria un minuto.
const HEATMAP_CACHE_MS = 60_000;
const heatmapCache = new Map(); // 'BTC:24h' → { data, at }

export function resetState() {
  resultByUid.clear();
  lastSample = 0;
  resetLimits();
  heatmapCache.clear();
  scalpingCache.clear();
  intradiaCache.clear();
  velasCache.clear();
  liveYoutube = null;
  rankingCache = null;
  rankingPhotos = new Map();
  liveYoutubeWarnedAt = 0;
  newsCache.clear();
  resetCalendar();
  clearTranslations();
  cycleCache = null;
  whalesCache = null;
  liveCache.clear();
  panelCache.clear();
  resetAfiliados();
  resetKickback();
  resetRevenue();
  resetDevuelto();
  resetHealth();
  webErrorWindow = { at: 0, n: 0 };
  clearLogs();
}

async function cachedResult(uid, now, store) {
  let entry = resultByUid.get(uid);
  if (!entry && store) {
    try {
      entry = await store.get(`res/${uid}`);
    } catch { // sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo)
      entry = null;
    }
  }
  return entry && entry.expires > now ? entry.result : null;
}

async function storeResult(uid, result, now, store) {
  const ttl = !result.ok ? CACHE_FAIL_MS : result.stats?.complete === false ? CACHE_PARTIAL_MS : CACHE_OK_MS;
  const entry = { result, expires: now + ttl };
  if (resultByUid.size > 5000) resultByUid.clear();
  resultByUid.set(uid, entry);
  if (store) {
    try {
      await store.set(`res/${uid}`, entry);
    } catch { /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */ }
  }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cache-Control': 'no-store',
};

function json(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      ...extraHeaders,
    },
  });
}

// La web (xztraders.com, con /socios/ para el área de socios) siempre está
// permitida; ALLOWED_ORIGINS añade otras (por ejemplo, pruebas en local).
export const SITE_ORIGINS = ['https://xztraders.com', 'https://www.xztraders.com'];

function allowedOrigins(env) {
  const extra = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return [...SITE_ORIGINS, ...extra];
}

// Origen permitido: la propia API o uno de ALLOWED_ORIGINS (la web).
function originAllowed(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  if (allowedOrigins(env).includes(origin)) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch { // sin log: origen no válido: se rechaza (no es un fallo)
    return false;
  }
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function sessionHours(env) {
  const hours = Number(env.SESSION_HOURS);
  return Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SESSION_HOURS;
}

function hasSecret(env) {
  return String(env.SESSION_SECRET || '').length >= 32;
}

// Sesión del socio. Con el registro activo (src/cuentas.js), solo valen las
// abiertas con una cuenta de email verificado (acc) y la demo: las antiguas,
// solo con el UID, dejan de valer y la web lleva a crear la cuenta.
function memberSession(request, env, now) {
  const session = readRawSession(readBearer(request), hasSecret(env) ? env.SESSION_SECRET : null, now);
  if (!session) return null;
  if (accountsEnabled(env) && !session.acc && !session.demo) return null;
  return session;
}

// Contraseña de socios (LOGIN_PASSWORD; sin ella, basta el UID). Las
// actualizaciones en segundo plano de la web llevan la sesión abierta del mismo
// UID y no la necesitan. Los intentos fallidos cuentan en los límites de arriba.
function passwordOk(env, password, refresh) {
  const expected = String(env.LOGIN_PASSWORD || '');
  if (!expected || refresh) return true;
  const given = typeof password === 'string' ? password.trim() : '';
  return given.length > 0 && given.length <= 128 && timingSafeEqual(digest(given), digest(expected));
}

const LIMIT_CODES = { ip: 'rate_limited', uid: 'rate_limited', uids: 'too_many_uids' };
const limitResponse = (blocked) => {
  log('aviso', 'limite_bloqueado', { limite: blocked });
  return json({ ok: false, code: LIMIT_CODES[blocked] }, 429, { 'Retry-After': blocked === 'uids' ? '3600' : '600' });
};

async function readBody(request) {
  // Cuerpos grandes: ni se leen (los datos de la API caben en 2 KB).
  if (Number(request.headers.get('Content-Length')) > 2048) return null;
  try {
    const text = await request.text();
    if (text.length <= 2048) return JSON.parse(text);
  } catch { /* sin log: cuerpo no válido: la ruta responde 400 (no es un fallo) */ }
  return null;
}

/**
 * Comprueba un UID de LBANK o BingX (registrado con el enlace de XZ TRADERS,
 * depósito, volumen…), con los límites y la caché de siempre. Devuelve
 * { error: Response } o { uid, result, refresh, demo }.
 * - previous: la sesión abierta (si es del mismo UID, es una actualización).
 * - onlyRefresh: si no es una actualización, para antes de llamar al exchange
 *   (con el registro activo, ya no se entra solo con el UID).
 * - askPassword: comprueba LOGIN_PASSWORD (el acceso antiguo con UID).
 * - limits: false con el UID guardado de una cuenta (ya contó en sus límites).
 * - ipCounted: la IP ya contó en los límites de las cuentas (registro).
 */
async function checkUid(env, exchange, rawUid, { fetchImpl, now, ip, store, limitStore }, { previous = null, onlyRefresh = false, askPassword = false, password, limits = true, ipCounted = false } = {}) {
  if (!hasSecret(env)) {
    log('error', 'config_falta_secreto', { secreto: 'SESSION_SECRET' });
    return { error: json({ ok: false, code: 'unavailable' }, 503) };
  }
  if (exchange === 'bingx') {
    if (!hasBingx(env)) return { error: json({ ok: false, code: 'bingx_pending' }, 200) };
    const uid = parseBingxUid(rawUid);
    const key = uid ? `bx:${uid}` : null;
    const blocked = limits && (await checkLoginLimits({ ip, uid: key, secret: env.SESSION_SECRET, now, store: limitStore, countIp: !ipCounted }));
    if (blocked) return { error: limitResponse(blocked) };
    if (!uid) return { error: json({ ok: false, code: 'invalid_uid' }, 400) };
    const refresh = previous?.uid === uid;
    if (onlyRefresh && !refresh) return { error: json({ ok: false, code: 'registro_requerido' }, 200) };
    if (askPassword && !passwordOk(env, password, refresh)) return { error: json({ ok: false, code: 'bad_password' }, 401) };
    let result = await cachedResult(key, now, limitStore);
    if (!result) {
      try {
        result = { ...(await checkBingxMember(uid, bingxConfig(env), fetchImpl, now, store)), checkedAt: now };
      } catch (err) {
        if (!(err instanceof BingXError)) throw err;
        log('error', 'bingx_fallo', { error: err.message, codigo: err.code, estado: err.status });
        return { error: json({ ok: false, code: 'unavailable' }, 502) };
      }
      await storeResult(key, result, now, limitStore);
    }
    if (limits && !result.ok) await recordFailedUid({ ip, uid: key, secret: env.SESSION_SECRET, now, store: limitStore });
    return { uid, result, refresh, demo: false };
  }

  const config = readConfig(env);
  if (!config.apiKey || !config.secretKey) {
    log('error', 'config_falta_secreto', { secreto: 'LBANK_API_KEY/LBANK_API_SECRET' });
    return { error: json({ ok: false, code: 'unavailable' }, 503) };
  }
  const demo = isDemoUid(rawUid);
  const id = parseUid(rawUid);
  const uid = demo ? DEMO_UID : id ? id.openId || id.numOpenId : null;
  // Límites antes de nada (también cuentan los intentos con UID no válido).
  const blocked = limits && (await checkLoginLimits({ ip, uid, secret: env.SESSION_SECRET, now, store: limitStore, countIp: !ipCounted }));
  if (blocked) return { error: limitResponse(blocked) };
  if (demo) return { uid: DEMO_UID, result: { ok: true, stats: demoStats(now), checkedAt: now }, refresh: previous?.uid === DEMO_UID, demo: true };
  if (!id) return { error: json({ ok: false, code: 'invalid_uid' }, 400) };
  // Con la sesión abierta del mismo UID: actualización en segundo plano del panel.
  const refresh = previous?.uid === uid;
  if (onlyRefresh && !refresh) return { error: json({ ok: false, code: 'registro_requerido' }, 200) };
  if (askPassword && !passwordOk(env, password, refresh)) return { error: json({ ok: false, code: 'bad_password' }, 401) };

  let result = await cachedResult(uid, now, limitStore);
  if (!result) {
    if (await checkLbankBudget({ now, store: limitStore, refresh })) {
      log('aviso', 'lbank_cupo_agotado', {});
      return { error: json({ ok: false, code: 'busy' }, 503, { 'Retry-After': '60' }) };
    }
    try {
      result = { ...(await checkMember(id, config, fetchImpl, now, store)), checkedAt: now };
    } catch (err) {
      if (!(err instanceof LBankError)) throw err;
      log('error', 'lbank_fallo', { error: err.message, codigo: err.code, estado: err.status });
      return { error: json({ ok: false, code: 'unavailable' }, 502) };
    }
    await storeResult(uid, result, now, limitStore);
  }
  if (limits && !result.ok) await recordFailedUid({ ip, uid, secret: env.SESSION_SECRET, now, store: limitStore });
  return { uid, result, refresh, demo: false };
}

// Cuenta con un UID que aún no sale como socio en el exchange (no registrado
// con el enlace, o no directo): entra al panel con todo bloqueado y la tarea
// de registrarse. Se vuelve a comprobar en cada actualización del panel.
function pendingResult(exchange, code, now) {
  return { ok: true, checkedAt: now, stats: { exchange, pending: code, deposit: { ok: false, amount: 0 }, deposited: false } };
}

// Cuenta master (socios.master, la del dueño): todo desbloqueado sin preguntar
// al exchange y sin los enlaces privados (buildProfile), para enseñar la
// pantalla. Sin volumen inventado: las cifras salen a 0.
function masterResult(now) {
  return { ok: true, checkedAt: now, stats: { exchange: 'lbank', master: true, deposit: { ok: true, amount: null }, deposited: true, lifetime: 0, month: 0, previousMonth: 0, complete: true } };
}

// El UID guardado de una cuenta: socio o pendiente (errores del exchange, tal cual).
async function accountCheck(env, account, ctx) {
  if (account.master === true) return { uid: account.uid, result: masterResult(ctx.now), refresh: false, demo: false, master: true };
  const check = await checkUid(env, account.exchange, account.uid, ctx, { limits: false });
  if (check.error || check.result.ok) return check;
  return { ...check, result: pendingResult(account.exchange, check.result.code, ctx.now) };
}

// Emails automáticos (src/correos.js): la misma comprobación que al entrar,
// para la tarea diaria (netlify/functions/correos-job.mjs).
export const mailCheck = (env, ctx) => (account) => accountCheck(env, account, { ip: 'correos', fetchImpl: fetch, ...ctx, now: ctx.now ?? Date.now() });

// POST /api/baja ({u, t} o ?u=&t=, con {alta: true} para volver a recibirlos):
// deja de mandar los emails automáticos. El enlace va firmado (unsubToken).
// También es el «darse de baja con un clic» de Gmail (List-Unsubscribe-Post).
async function unsubscribe(request, env, ctx) {
  const url = new URL(request.url);
  const body = (await readBody(request)) || {};
  const u = String(body.u ?? url.searchParams.get('u') ?? '');
  const t = String(body.t ?? url.searchParams.get('t') ?? '');
  if (!unsubOk(env, u, t)) return json({ ok: false, code: 'invalid_link' }, 400);
  const accounts = accountsOf(env, ctx);
  if (!accounts) return json({ ok: false, code: 'unavailable' }, 503);
  const optout = body.alta !== true;
  try {
    const row = await accounts.update(u, { mail_optout: optout });
    if (!row) return json({ ok: false, code: 'invalid_link' }, 400);
  } catch (err) {
    if (!(err instanceof AccountsError)) throw err;
    log('error', 'cuentas_fallo', { donde: 'baja', error: err.message });
    return json({ ok: false, code: 'unavailable' }, 502);
  }
  ctx.count?.(optout ? 'bajas' : 'altas');
  log('info', optout ? 'baja' : 'alta', { cuenta: u });
  return json({ ok: true, optout }, 200);
}

// Registro guiado (main.js, initSignup): bienvenida → paso del exchange →
// elige exchange → enlace del exchange (o «ya tengo») → formulario (UID) →
// UID válido → intento de crear la cuenta → email enviado. «vuelve»: abrió
// otra vez /empezar/ y siguió donde lo dejó. «confirmado» lo cuenta solo el
// servidor (verify), nunca la web.
export const FUNNEL_STEPS = ['bienvenida', 'exchange', 'elige', 'enlace', 'ya-tengo', 'uid', 'datos', 'intento', 'enviado', 'vuelve', 'error'];
// Por qué no pudieron crear la cuenta (los códigos de error del formulario).
export const FUNNEL_ERRORS = ['email_invalid', 'password_short', 'password_long', 'invalid_uid', 'email_taken', 'uid_taken', 'rate_limited', 'too_many_uids', 'bingx_pending', 'unavailable', 'otro'];
const FUNNEL_EXCHANGES = ['lbank', 'bingx'];

// POST /api/visita { p: ruta, e: true si llega de fuera } o { f: paso del
// registro, x: exchange, c: código de error }: cuenta la visita (sin cookies,
// sin IP: solo la página y el día). La manda main.js.
async function visit(request, { count }) {
  if (isBot(request.headers.get('User-Agent'))) return new Response(null, { status: 204 });
  const body = await readBody(request);
  // Pasos del registro guiado (/empezar/): el contador del paso y, si lo hay,
  // el del exchange (embudo:uid y embudo:uid:lbank). Los errores, por código.
  if (FUNNEL_STEPS.includes(body?.f)) {
    if (body.f === 'error') {
      count(`embudo:error:${FUNNEL_ERRORS.includes(body.c) ? body.c : 'otro'}`);
      return new Response(null, { status: 204 });
    }
    count(`embudo:${body.f}`);
    if (FUNNEL_EXCHANGES.includes(body.x)) count(`embudo:${body.f}:${body.x}`);
    return new Response(null, { status: 204 });
  }
  const p = visitPath(body?.p);
  if (!p) return new Response(null, { status: 204 });
  count('visitas:paginas');
  count(p.startsWith('/socios/') ? 'visitas:socios' : 'visitas:publicas');
  if (body.e === true) count('visitas:entradas');
  count(`pagina:${p}`);
  return new Response(null, { status: 204 });
}

// Errores de JavaScript del navegador (main.js, reportError): quedan en el
// registro (web_error) y en el contador «errores:web». Sin datos personales:
// la página (sin parámetros), el mensaje y el archivo/línea, recortados.
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
let webErrorWindow = { at: 0, n: 0 };
const WEB_ERRORS_MAX = 100; // por instancia cada 10 minutos (contra el abuso)
async function webError(request, { count, now }) {
  if (isBot(request.headers.get('User-Agent'))) return new Response(null, { status: 204 });
  if (now - webErrorWindow.at > 600_000) webErrorWindow = { at: now, n: 0 };
  if (++webErrorWindow.n > WEB_ERRORS_MAX) return new Response(null, { status: 204 });
  const body = await readBody(request);
  const pagina = visitPath(body?.p);
  const mensaje = clip(body?.m, 200).trim();
  if (!pagina || !mensaje) return new Response(null, { status: 204 });
  const fuente = clip(String(body?.s || '').split(/[?#]/)[0].replace(/^https?:\/\/[^/]+/, ''), 120);
  count('errores:web');
  log('aviso', 'web_error', { pagina, mensaje, fuente: fuente || null, linea: Number.isInteger(body?.l) ? body.l : null, tipo: ['promesa', 'capturado'].includes(body?.t) ? body.t : 'error' });
  return new Response(null, { status: 204 });
}

// Salud (GET /api/salud): para la vigilancia (salud-cron.mjs, GitHub Actions y
// la revisión diaria). Dice si la API, la base de datos y el correo están bien,
// sin ningún secreto ni dato. 200 si todo bien; 503 si algo falla. Se guarda
// 1 minuto (no se puede usar para cargar Supabase).
let healthCache = null;
const HEALTH_MS = 60_000;
export const resetHealth = () => void (healthCache = null);
async function health(request, env, { now, stats, fetchImpl }) {
  if (healthCache && now - healthCache.at < HEALTH_MS) return json(healthCache.body, healthCache.body.ok ? 200 : 503);
  const servicios = { api: 'ok' };
  servicios.config = hasSecret(env) && env.LBANK_API_KEY && env.LBANK_API_SECRET ? 'ok' : 'falta';
  const db = stats || (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY ? supabaseStats(env, fetchImpl) : null);
  let hoy = null;
  if (!db) servicios.base_datos = 'sin_config';
  else {
    try {
      hoy = await db.day(madridDay(now));
      servicios.base_datos = 'ok';
    } catch (err) {
      log('aviso', 'salud_base_datos_fallo', { error: err.message });
      servicios.base_datos = 'fallo';
    }
  }
  // Correo: configurado y sin fallos hoy (los cuenta loggedMailer y la tarea de correos).
  const fallos = hoy ? (hoy['emails:fallo'] || 0) + (hoy['errores:resend'] || 0) : 0;
  servicios.correo = !env.RESEND_API_KEY ? 'sin_config' : fallos ? 'fallos_hoy' : 'ok';
  // Un email suelto que falla no tumba la salud (lo avisa la vigilancia); 3 o más, sí.
  const ok = servicios.config === 'ok' && servicios.base_datos === 'ok' && servicios.correo !== 'sin_config' && fallos < 3;
  // Sin cifras ni secretos: solo si cada servicio está bien.
  const body = { ok, servicios, ts: new Date(now).toISOString() };
  if (!ok) log('aviso', 'salud_mal', { servicios, fallos_correo_hoy: fallos });
  healthCache = { at: now, body };
  return json(body, ok ? 200 : 503);
}

// UID con el formato del exchange (sin preguntar al exchange): el de la cuenta.
function uidFormat(env, exchange, raw) {
  if (exchange === 'bingx') return parseBingxUid(raw);
  if (isDemoUid(raw)) return env.DEMO_ACCOUNTS ? DEMO_UID : null;
  const id = parseUid(raw);
  return id ? id.openId || id.numOpenId : null;
}

// Token y panel de una sesión (con la cuenta, si la hay).
function sessionResponse(env, now, { uid, result, demo, acc, master }) {
  const session = { uid, at: result.checkedAt, stats: result.stats, ...(demo ? { demo: true } : {}), ...(acc ? { acc } : {}), ...(master ? { master: true } : {}) };
  return json({ ok: true, token: createSession(session, env.SESSION_SECRET, now, sessionHours(env)), profile: buildProfile(session, env, now) }, 200);
}

async function login(request, env, ctx) {
  const payload = await readBody(request);
  if (payload && 'email' in payload) return accountLogin(env, payload, ctx);
  // Con el UID: la actualización en segundo plano del panel abierto (lleva la
  // sesión), la cuenta demo o, sin el registro activo, el acceso de antes.
  const previous = memberSession(request, env, ctx.now);
  // Actualización del panel de la cuenta master: igual, sin preguntar al exchange.
  if (previous?.master && previous.acc && String(payload?.uid ?? '') === previous.uid) {
    return sessionResponse(env, ctx.now, { uid: previous.uid, result: masterResult(ctx.now), acc: previous.acc, master: true });
  }
  const exchange = payload?.exchange === 'bingx' ? 'bingx' : 'lbank';
  const onlyRefresh = accountsEnabled(env) && !(exchange === 'lbank' && isDemoUid(payload?.uid));
  const check = await checkUid(env, exchange, payload?.uid, ctx, { previous, onlyRefresh, askPassword: true, password: payload?.password });
  if (check.error) return check.error;
  const acc = check.refresh ? previous?.acc : undefined;
  if (!check.result.ok && acc) return sessionResponse(env, ctx.now, { ...check, result: pendingResult(exchange, check.result.code, ctx.now), acc });
  if (!check.result.ok) return json({ ok: false, code: check.result.code }, 200);
  return sessionResponse(env, ctx.now, { ...check, acc });
}

// ───────────────────────── Cuentas de socio (src/cuentas.js)

function accountsOf(env, { accounts, fetchImpl }) {
  if (!accountsEnabled(env) || !hasSecret(env)) return null;
  return accounts || supabaseAccounts(env, fetchImpl);
}

// Cada email queda en el registro (email_enviado / email_fallo, sin el destinatario).
const mailerOf = (env, { mailer, fetchImpl, count }) => loggedMailer(mailer || resendMailer(env, fetchImpl), { count });
const iso = (ms) => new Date(ms).toISOString();
const expired = (value, now) => !value || Date.parse(value) <= now;

// Límites por IP y por email (los mismos contadores que el login).
const mailLimits = (env, email, { ip, now, limitStore }) => checkEmailLimits({ ip, email, secret: env.SESSION_SECRET, now, store: limitStore });

async function sendVerify(env, ctx, account, now) {
  const token = newToken();
  await ctx.accounts.update(account.id, { verify_hash: tokenHash(token), verify_exp: iso(now + VERIFY_HOURS * 3_600_000), mail_at: iso(now) });
  await mailerOf(env, ctx)({ to: account.email, ...verifyEmail(env, token) });
  ctx.count?.('emails:verificacion');
}

const recentlyMailed = (account, now) => account.mail_at && now - Date.parse(account.mail_at) < MAIL_GAP_MS;

// Errores de Supabase o Resend: «unavailable», sin detalles.
async function withAccounts(env, ctx, fn) {
  const accounts = accountsOf(env, ctx);
  if (!accounts) return json({ ok: false, code: 'unavailable' }, 503);
  try {
    return await fn({ ...ctx, accounts });
  } catch (err) {
    if (!(err instanceof AccountsError)) throw err;
    log('error', 'cuentas_fallo', { error: err.message });
    return json({ ok: false, code: 'unavailable' }, 502);
  }
}

// POST /api/registro { email, password, uid, exchange }
function register(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const body = await readBody(request);
    const email = normalizeEmail(body?.email);
    const blocked = await mailLimits(env, email, c);
    if (blocked) return limitResponse(blocked);
    if (!email) return json({ ok: false, code: 'email_invalid' }, 400);
    const problem = passwordProblem(body?.password);
    if (problem) return json({ ok: false, code: problem }, 400);
    const exchange = body?.exchange === 'bingx' ? 'bingx' : 'lbank';
    if (exchange === 'bingx' && !hasBingx(env)) return json({ ok: false, code: 'bingx_pending' }, 200);
    // Solo el formato: que sea socio se comprueba ya dentro, en el panel.
    const uid = uidFormat(env, exchange, body?.uid);
    if (!uid) return json({ ok: false, code: 'invalid_uid' }, 400);

    const existing = await c.accounts.byEmail(email);
    if (existing?.verified) return json({ ok: false, code: 'email_taken' }, 409);
    if (await c.accounts.verifiedByUid(exchange, uid)) return json({ ok: false, code: 'uid_taken' }, 409);

    const row = { email, pass_hash: await hashPassword(body.password), exchange, uid };
    // Sin confirmar todavía: se puede volver a registrar (otra contraseña u otro UID).
    let account = existing ? await c.accounts.update(existing.id, row) : await c.accounts.insert(row);
    if (!account) return json({ ok: false, code: 'email_taken' }, 409);
    if (!recentlyMailed(existing || {}, c.now)) await sendVerify(env, c, account, c.now);
    c.count?.('registros');
    return json({ ok: true, sent: true }, 200);
  });
}

// POST /api/verificar { token } → confirma el email y abre la sesión.
function verify(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const body = await readBody(request);
    const blocked = await mailLimits(env, null, c);
    if (blocked) return limitResponse(blocked);
    if (!validToken(body?.token)) return json({ ok: false, code: 'token_invalid' }, 400);
    const account = await c.accounts.byVerifyHash(tokenHash(body.token));
    if (!account || expired(account.verify_exp, c.now)) return json({ ok: false, code: 'token_invalid' }, 400);
    if (await c.accounts.verifiedByUid(account.exchange, account.uid)) return json({ ok: false, code: 'uid_taken' }, 409);
    const done = await c.accounts.update(account.id, { verified: true, verified_at: iso(c.now), verify_hash: null, verify_exp: null, mail_at: null, last_login: iso(c.now) });
    if (!done) return json({ ok: false, code: 'uid_taken' }, 409);
    c.count?.('verificaciones');
    // Último paso del embudo: confirmó el email (también las altas de /acceso/).
    c.count?.('embudo:confirmado');
    c.count?.(`embudo:confirmado:${account.exchange === 'bingx' ? 'bingx' : 'lbank'}`);
    const check = await accountCheck(env, account, c);
    if (check.error) return check.error;
    return sessionResponse(env, c.now, { ...check, acc: account.id });
  });
}

// POST /api/login { email, password }
function accountLogin(env, body, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const email = normalizeEmail(body?.email);
    const blocked = await mailLimits(env, email, c);
    if (blocked) return limitResponse(blocked);
    const account = email ? await c.accounts.byEmail(email) : null;
    const good = account ? await checkPassword(body?.password, account.pass_hash) : await dummyCheck(body?.password);
    if (!account || !good) return json({ ok: false, code: 'bad_credentials' }, 401);
    if (!account.verified) return json({ ok: false, code: 'not_verified' }, 403);
    const check = await accountCheck(env, account, c);
    if (check.error) return check.error;
    await c.accounts.update(account.id, { last_login: iso(c.now) });
    c.count?.('entradas:cuenta');
    return sessionResponse(env, c.now, { ...check, acc: account.id });
  });
}

// POST /api/reenviar { email } → otra vez el email de confirmación. Siempre
// responde igual, exista o no la cuenta.
function resendVerify(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const body = await readBody(request);
    const email = normalizeEmail(body?.email);
    const blocked = await mailLimits(env, email, c);
    if (blocked) return limitResponse(blocked);
    const account = email ? await c.accounts.byEmail(email) : null;
    if (account && !account.verified && !recentlyMailed(account, c.now)) await sendVerify(env, c, account, c.now);
    return json({ ok: true, sent: true }, 200);
  });
}

// POST /api/olvido { email } → enlace para cambiar la contraseña (1 hora).
function forgot(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const body = await readBody(request);
    const email = normalizeEmail(body?.email);
    const blocked = await mailLimits(env, email, c);
    if (blocked) return limitResponse(blocked);
    const account = email ? await c.accounts.byEmail(email) : null;
    if (account?.verified && !recentlyMailed(account, c.now)) {
      const token = newToken();
      await c.accounts.update(account.id, { reset_hash: tokenHash(token), reset_exp: iso(c.now + RESET_HOURS * 3_600_000), mail_at: iso(c.now) });
      await mailerOf(env, c)({ to: account.email, ...resetEmail(env, token) });
      c.count?.('emails:reset');
    }
    return json({ ok: true, sent: true }, 200);
  });
}

// POST /api/restablecer { token, password } → contraseña nueva y sesión abierta.
function resetPassword(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const body = await readBody(request);
    const blocked = await mailLimits(env, null, c);
    if (blocked) return limitResponse(blocked);
    if (!validToken(body?.token)) return json({ ok: false, code: 'token_invalid' }, 400);
    const problem = passwordProblem(body?.password);
    if (problem) return json({ ok: false, code: problem }, 400);
    const account = await c.accounts.byResetHash(tokenHash(body.token));
    if (!account || expired(account.reset_exp, c.now)) return json({ ok: false, code: 'token_invalid' }, 400);
    await c.accounts.update(account.id, { pass_hash: await hashPassword(body.password), reset_hash: null, reset_exp: null, last_login: iso(c.now) });
    const check = await accountCheck(env, account, c);
    if (check.error) return check.error;
    return sessionResponse(env, c.now, { ...check, acc: account.id });
  });
}

// ───────────────────────── Perfil (src/perfil.js)

// Telegram guardado o quitado: se cuenta y queda en el registro (sin el usuario).
function telegramSaved(c, telegram) {
  c.count?.(telegram ? 'perfil:telegram' : 'perfil:telegram_quitado');
  log('info', 'perfil_telegram', { accion: telegram ? 'guardado' : 'quitado' });
}

// La cuenta de la sesión (verificada) o la respuesta de error.
async function profileAccount(request, env, c) {
  const session = memberSession(request, env, c.now);
  if (session?.demo) return { error: json({ ok: false, code: 'demo' }, 403) };
  if (!session?.acc) return { error: json({ ok: false, code: 'no_session' }, 401) };
  const account = await c.accounts.byId(session.acc);
  if (!account?.verified) return { error: json({ ok: false, code: 'no_session' }, 401) };
  return { account, session };
}

async function readPhoto(store, id) {
  try {
    return (await store?.get(photoKey(id))) || null;
  } catch { // sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo)
    return null;
  }
}

// GET /api/perfil → { perfil }. POST /api/perfil:
//   { accion: 'alias', alias, telegram? } alias nuevo ('' o null lo quita); con
//                                         «telegram», también el Telegram (popup)
//   { accion: 'telegram', telegram }      usuario de Telegram ('' o null lo quita)
//   { accion: 'foto', foto }              data URL (null la quita)
//   { accion: 'clave', actual, nueva }    contraseña nueva (aviso por email)
function profile(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const { account, session, error } = await profileAccount(request, env, c);
    // Rango de trader (Hierro V … Leyenda) por su volumen acumulado (la sesión).
    const rango = publicRank(session?.stats?.lifetime);
    if (error) return error;
    if (request.method === 'GET') return json({ ok: true, rango, perfil: profileOf(account, await readPhoto(c.photoStore, account.id)) }, 200);

    let body = null;
    try {
      const text = await request.text();
      if (text.length <= PROFILE_BODY_MAX) body = JSON.parse(text);
    } catch { /* sin log: cuerpo no válido: responde 400 (no es un fallo) */ }
    if (!body || typeof body !== 'object') return json({ ok: false, code: 'bad_request' }, 400);

    if (body.accion === 'alias') {
      const alias = cleanAlias(body.alias);
      if (alias === undefined) return json({ ok: false, code: 'bad_alias' }, 400);
      const withTelegram = Object.hasOwn(body, 'telegram');
      const telegram = withTelegram ? cleanTelegram(body.telegram) : null;
      if (telegram === undefined) return json({ ok: false, code: 'bad_telegram' }, 400);
      const patch = withTelegram ? { alias, telegram } : { alias };
      // Único (sin distinguir mayúsculas): índice socios_alias_unico en Supabase;
      // si otro socio ya lo tiene, update devuelve null (conflicto 409).
      const saved = await c.accounts.update(account.id, patch);
      if (!saved && alias) return json({ ok: false, code: 'alias_taken' }, 409);
      c.count?.('perfil:alias');
      if (withTelegram && telegram !== (account.telegram || null)) telegramSaved(c, telegram);
      return json({ ok: true, rango, perfil: profileOf(saved || { ...account, ...patch }, await readPhoto(c.photoStore, account.id)) }, 200);
    }

    if (body.accion === 'telegram') {
      const telegram = cleanTelegram(body.telegram);
      if (telegram === undefined) return json({ ok: false, code: 'bad_telegram' }, 400);
      const saved = await c.accounts.update(account.id, { telegram });
      if (!saved) {
        log('error', 'perfil_telegram_fallo', { cuenta: account.id });
        return json({ ok: false, code: 'unavailable' }, 503);
      }
      telegramSaved(c, telegram);
      return json({ ok: true, rango, perfil: profileOf(saved, await readPhoto(c.photoStore, account.id)) }, 200);
    }

    if (body.accion === 'foto') {
      if (!c.photoStore) return json({ ok: false, code: 'unavailable' }, 503);
      if (body.foto === null) {
        await c.photoStore.set(photoKey(account.id), null);
        await c.accounts.update(account.id, { foto_at: null });
        return json({ ok: true, rango, perfil: profileOf(account, null) }, 200);
      }
      const photo = parsePhoto(body.foto);
      if (photo.error) return json({ ok: false, code: photo.error }, 400);
      await c.photoStore.set(photoKey(account.id), photo);
      await c.accounts.update(account.id, { foto_at: iso(c.now) });
      c.count?.('perfil:foto');
      return json({ ok: true, rango, perfil: profileOf(account, photo) }, 200);
    }

    if (body.accion === 'clave') {
      // Los mismos límites que el acceso con email (por IP y por cuenta).
      const blocked = await mailLimits(env, account.email, c);
      if (blocked) return limitResponse(blocked);
      if (!(await checkPassword(body.actual, account.pass_hash))) return json({ ok: false, code: 'bad_password' }, 400);
      const problem = passwordProblem(body.nueva);
      if (problem) return json({ ok: false, code: problem }, 400);
      if (body.nueva === body.actual) return json({ ok: false, code: 'same_password' }, 400);
      await c.accounts.update(account.id, { pass_hash: await hashPassword(body.nueva), reset_hash: null, reset_exp: null });
      c.count?.('perfil:clave');
      try {
        await mailerOf(env, c)({ to: account.email, ...passwordChangedEmail(env) });
      } catch (err) {
        log('aviso', 'email_aviso_contrasena_fallo', { error: err.message });
      }
      return json({ ok: true }, 200);
    }
    return json({ ok: false, code: 'bad_request' }, 400);
  });
}

// POST /api/cambiar-uid { uid, exchange } (con la sesión de la cuenta):
// corrige el UID de una cuenta que aún no sale como socio, lo comprueba en el
// exchange al momento y devuelve la sesión nueva. Una cuenta que ya es socio
// no puede cambiarlo (vería los datos de otro): eso, por Soporte.
function changeUid(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    const session = memberSession(request, env, c.now);
    if (!session?.acc) return json({ ok: false, code: 'no_session' }, 401);
    const account = await c.accounts.byId(session.acc);
    if (!account?.verified) return json({ ok: false, code: 'no_session' }, 401);
    if (account.master || !session.stats?.pending) return json({ ok: false, code: 'uid_locked' }, 403);
    const body = await readBody(request);
    const exchange = body?.exchange === 'bingx' ? 'bingx' : 'lbank';
    if (exchange === 'bingx' && !hasBingx(env)) return json({ ok: false, code: 'bingx_pending' }, 200);
    const uid = uidFormat(env, exchange, body?.uid);
    if (!uid) return json({ ok: false, code: 'invalid_uid' }, 400);
    const same = account.exchange === exchange && account.uid === uid;
    if (!same && (await c.accounts.verifiedByUid(exchange, uid))) return json({ ok: false, code: 'uid_taken' }, 409);
    // Comprobación en el exchange, con los límites del login (UID distintos por IP).
    const check = await checkUid(env, exchange, body.uid, c);
    if (check.error) return check.error;
    if (!same && !(await c.accounts.update(account.id, { exchange, uid }))) return json({ ok: false, code: 'uid_taken' }, 409);
    const result = check.result.ok ? check.result : pendingResult(exchange, check.result.code, c.now);
    return sessionResponse(env, c.now, { uid, result, acc: account.id });
  });
}

// Indicador XZ Scalping (src/scalping.js): velas y señales, solo con sesión y
// depósito. Las velas de cada moneda y temporalidad se guardan en memoria
// unos segundos, las mismas para todos.
const SCALPING_CACHE_MS = { 1: 10_000, 5: 30_000 };
const scalpingCache = new Map(); // `${coin}:${tf}` → { candles, view, at }

async function scalping(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  const url = new URL(request.url);
  const coin = String(url.searchParams.get('moneda') || 'BTC').toUpperCase();
  const tf = String(url.searchParams.get('tf') || '1');
  if (!SCALPING_COINS.includes(coin) || !SCALPING_TFS[tf]) return json({ ok: false, code: 'bad_request' }, 400);
  const key = `${coin}:${tf}`;
  const cached = scalpingCache.get(key);
  if (!cached || now - cached.at > SCALPING_CACHE_MS[tf]) {
    try {
      const candles = await fetchCandles(coin, tf, cached?.candles, fetchImpl);
      scalpingCache.set(key, { candles, view: scalpingView(coin, tf, candles, now), at: now });
    } catch (err) {
      log('aviso', 'mercado_fallo', { fuente: 'scalping', error: err.message });
      if (!cached) return json({ ok: false, code: 'unavailable' }, 503);
    }
  }
  return json({ ok: true, scalping: scalpingCache.get(key).view }, 200);
}

// GET /api/mercado/velas?moneda=ETH&tf=15m&paginas=3 (src/velas.js): las
// velas de los gráficos de la web, con sesión y depósito. En memoria unos
// segundos (VELAS_TFS), las mismas para todos. Si OKX falla y no hay nada
// guardado, 503: la web las pide entonces directamente a OKX.
const velasCache = new Map(); // `${coin}:${tf}:${pages}` → { velas, at }
const VELAS_CACHE_MAX = 300;

async function velas(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  const url = new URL(request.url);
  const coin = String(url.searchParams.get('moneda') || 'BTC').toUpperCase();
  const tf = String(url.searchParams.get('tf') || '15m');
  const pages = Number(url.searchParams.get('paginas') ?? 3);
  if (!COINS.includes(coin) || !Object.hasOwn(VELAS_TFS, tf) || !Number.isInteger(pages) || pages < 0 || pages > VELAS_MAX_PAGES) return json({ ok: false, code: 'bad_request' }, 400);
  const key = `${coin}:${tf}:${pages}`;
  const cached = velasCache.get(key);
  if (!cached || now - cached.at > VELAS_TFS[tf].ttl) {
    try {
      const list = await okxBars(coin, tf, pages, fetchImpl);
      if (!list.length) throw new Error('OKX velas: vacío');
      velasCache.delete(key);
      velasCache.set(key, { velas: list, at: now });
      // Como mucho VELAS_CACHE_MAX combinaciones: fuera la más antigua.
      if (velasCache.size > VELAS_CACHE_MAX) velasCache.delete(velasCache.keys().next().value);
    } catch (err) {
      log('aviso', 'mercado_fallo', { fuente: 'velas', moneda: coin, tf, error: err.message });
      if (!cached) return json({ ok: false, code: 'unavailable' }, 503);
    }
  }
  return json({ ok: true, moneda: coin, tf, velas: velasCache.get(key).velas }, 200);
}

// GET /api/ranking (src/ranking.js): el ranking semanal de volumen de futuros en
// LBANK, que calcula cada hora ranking-job. Con sesión de socio (sin depósito).
// Lo guardado se lee como mucho una vez por minuto.
async function ranking(request, env, { now, store }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (!rankingCache || now - rankingCache.at > RANKING.cacheMs) {
    let saved = null;
    try {
      saved = store ? await store.get(RANKING.key) : null;
    } catch (err) {
      log('aviso', 'ranking_lectura_fallo', { error: err?.message });
      if (rankingCache) saved = rankingCache.saved;
    }
    rankingCache = { at: now, saved };
  }
  return json(rankingView(rankingCache.saved, { acc: session.acc ?? null, uid: session.uid }, now, env), 200, { 'Cache-Control': 'private, no-store' });
}

// GET /api/ranking/foto?f=<clave>: la foto de perfil de un socio del top
// (la clave la da /api/ranking; no dice quién es). Con sesión. Si quitó la
// foto, { foto: null } y la web deja la inicial. 10 min en memoria.
const RANKING_PHOTO_MS = 10 * 60_000;
let rankingPhotos = new Map(); // id → { at, foto }
async function rankingPhoto(request, env, { now, store, photoStore }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  const ref = new URL(request.url).searchParams.get('f') || '';
  if (!/^[\w-]{22}$/.test(ref)) return json({ ok: false, code: 'bad_request' }, 400);
  if (!rankingCache || now - rankingCache.at > RANKING.cacheMs) {
    try {
      rankingCache = { at: now, saved: store ? await store.get(RANKING.key) : null };
    } catch { // sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo)
      if (!rankingCache) return json({ ok: false, code: 'unavailable' }, 503);
    }
  }
  const top = Array.isArray(rankingCache?.saved?.filas) ? rankingCache.saved.filas.slice(0, RANKING.top) : [];
  const row = top.find((f) => f.foto && photoRef(env, f.id) === ref);
  if (!row) return json({ ok: false, code: 'not_found' }, 404);
  let hit = rankingPhotos.get(row.id);
  if (!hit || now - hit.at > RANKING_PHOTO_MS) {
    hit = { at: now, foto: photoUrl(await readPhoto(photoStore, row.id)) };
    if (rankingPhotos.size >= 2 * RANKING.top) rankingPhotos = new Map();
    rankingPhotos.set(row.id, hit);
  }
  return json({ ok: true, foto: hit.foto }, 200, { 'Cache-Control': 'private, max-age=300' });
}

// GET /api/directo (src/directo.js): ¿está el dueño en directo en YouTube?
// Para el botón «YouTube» / «EN DIRECTO» de arriba del área de socios. Sin
// sesión (es su canal público). YouTube se mira como mucho cada 2 minutos
// (al minuto si falla); el aviso de fallo, como mucho cada 30 minutos.
let rankingCache = null; // { at, saved }
let liveYoutube = null; // { live, videoId, at, ok }
let liveYoutubeWarnedAt = 0;
const LIVE_WARN_MS = 30 * 60_000;

async function directo(request, { now, fetchImpl }) {
  const fresh = liveYoutube && now - liveYoutube.at < (liveYoutube.ok ? DIRECTO.ttlMs : DIRECTO.failTtlMs);
  if (!fresh) {
    try {
      const found = await fetchLive(fetchImpl);
      liveYoutube = { ...found, at: now, ok: true };
    } catch (err) {
      // Si falla, «no en directo» (la web enseña «YouTube»): nunca un «EN DIRECTO» falso.
      liveYoutube = { live: false, at: now, ok: false };
      if (now - liveYoutubeWarnedAt >= LIVE_WARN_MS) {
        liveYoutubeWarnedAt = now;
        log('aviso', 'directo_fallo', { error: String(err?.message || err).slice(0, 200) });
      }
    }
  }
  const live = liveYoutube.live === true && Boolean(liveYoutube.videoId);
  return json({ ok: liveYoutube.ok, live, url: live ? watchUrl(liveYoutube.videoId) : DIRECTO.channel }, 200, { 'Cache-Control': 'public, max-age=60' });
}

// Indicador XZ Intradía 1H (src/intradia.js): igual que el Scalping, con
// sesión y depósito, y las velas en memoria un minuto.
const INTRADIA_CACHE_MS = 60_000;
const intradiaCache = new Map(); // `${coin}:${tf}` → { candles, view, at }

async function intradia(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  const url = new URL(request.url);
  const coin = String(url.searchParams.get('moneda') || 'BTC').toUpperCase();
  const tf = String(url.searchParams.get('tf') || '60');
  if (!INTRADIA_COINS.includes(coin) || !INTRADIA_TFS[tf]) return json({ ok: false, code: 'bad_request' }, 400);
  const key = `${coin}:${tf}`;
  const cached = intradiaCache.get(key);
  if (!cached || now - cached.at > INTRADIA_CACHE_MS) {
    try {
      const candles = await fetchIntradiaCandles(coin, tf, cached?.candles, fetchImpl);
      intradiaCache.set(key, { candles, view: intradiaView(coin, tf, candles, now), at: now });
    } catch (err) {
      log('aviso', 'mercado_fallo', { fuente: 'intradia', error: err.message });
      if (!cached) return json({ ok: false, code: 'unavailable' }, 503);
    }
  }
  return json({ ok: true, intradia: intradiaCache.get(key).view }, 200);
}

// Acceso con el UID de BingX: mismos límites y caché que LBANK, con «bx:»
// delante del UID para no mezclarlo con los UID numéricos de LBANK.
// Academia (src/academia.js): módulos y clases, solo con sesión de socio.
function academia(request, env, { now }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  return json({ ok: true, modulos: academiaForMembers() }, 200);
}

// Mapa de calor de liquidaciones (src/heatmap.js): solo con sesión de socio.
async function heatmap(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  const url = new URL(request.url);
  const coin = String(url.searchParams.get('moneda') || 'BTC').toUpperCase();
  const range = String(url.searchParams.get('rango') || '24h');
  if (!HEATMAP_COINS.includes(coin) || !HEATMAP_RANGES[range]) return json({ ok: false, code: 'bad_request' }, 400);
  const key = `${coin}:${range}`;
  const cached = heatmapCache.get(key);
  if (!cached || now - cached.at > HEATMAP_CACHE_MS) {
    try {
      heatmapCache.set(key, { data: { coin, range, ...buildHeatmap(await fetchMarket(coin, range, fetchImpl)), updated: now }, at: now });
    } catch (err) {
      log('aviso', 'mercado_fallo', { fuente: 'mapa', error: err.message });
      if (!cached) return json({ ok: false, code: 'unavailable' }, 503);
    }
  }
  return json({ ok: true, mapa: heatmapCache.get(key).data }, 200);
}

// Noticias de Watcher Guru (src/noticias.js): solo con sesión de socio y
// depósito. Un minuto de caché por feed: todos los socios comparten la consulta.
const NEWS_CACHE_MS = 60_000;
const newsCache = new Map(); // 'cripto' → { items, at }

async function news(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  const feed = String(new URL(request.url).searchParams.get('feed') || 'cripto');
  if (!Object.hasOwn(NEWS_FEEDS, feed)) return json({ ok: false, code: 'bad_request' }, 400);
  const cached = newsCache.get(feed);
  if (!cached || now - cached.at > NEWS_CACHE_MS) {
    try {
      newsCache.set(feed, { items: await translateNews(await fetchNews(feed, fetchImpl), fetchImpl), at: now });
    } catch (err) {
      log('aviso', 'mercado_fallo', { fuente: 'noticias', error: err.message });
      if (!cached) return json({ ok: false, code: 'unavailable' }, 503);
      cached.at = now - NEWS_CACHE_MS + 15_000; // reintenta en 15 s, con las de antes
    }
  }
  const entry = newsCache.get(feed);
  return json({ ok: true, noticias: { feed, items: entry.items, updated: entry.at } }, 200);
}

// Lista de respaldo del calendario económico (src/calendario.js): por si el
// widget de Investing no carga. Solo con sesión de socio y depósito.
async function calendar(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  try {
    return json({ ok: true, calendario: await getCalendar({ fetchImpl, now }) }, 200);
  } catch (err) {
    log('aviso', 'mercado_fallo', { fuente: 'calendario', error: err.message });
    return json({ ok: false, code: 'unavailable' }, 503);
  }
}

// Ciclo de Bitcoin (src/ciclo.js): solo con sesión de socio y depósito. Una
// hora de caché: el precio diario y la altura de bloque cambian despacio.
const CYCLE_CACHE_MS = 60 * 60_000;
let cycleCache = null; // { data, at }

async function cycle(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  if (!cycleCache || now - cycleCache.at > CYCLE_CACHE_MS) {
    try {
      cycleCache = { data: await loadCycle(fetchImpl, now), at: now };
    } catch (err) {
      log('aviso', 'mercado_fallo', { fuente: 'ciclo', error: err.message });
      if (!cycleCache) return json({ ok: false, code: 'unavailable' }, 503);
    }
  }
  return json({ ok: true, ciclo: cycleCache.data }, 200);
}

// Logros (src/logros.js): con sesión de socio y depósito. Los conseguidos se
// guardan (v1/logros/<uid>) con su fecha y número de serie, y v1/logros/_conteo
// lleva cuántos socios tiene cada uno. La cuenta demo no guarda nada.
const LOGROS_KEY = (uid) => `v1/logros/${uid}`;
const LOGROS_COUNT = 'v1/logros/_conteo';
async function achievements(request, env, { now, store, achievementStore = store }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  const uid = session.uid;
  const stats = session.stats || {};
  const demo = isDemoUid(uid);
  const bingx = exchangeOf(stats) === 'bingx';
  try {
    // Historial diario de volumen (el que guarda src/history.js).
    const days = {};
    if (store && !demo) {
      const keys = bingx ? ['bingx'] : readConfig(env).tradeTypes;
      for (const k of keys) Object.assign(days, (await store.get(`v1/${k}/${uid}`))?.days || {});
    }
    const ctx = achievementContext({ days, stats, now });
    // Los minteados antes del almacén propio estaban en el del volumen: se copian al leerlos.
    const legacy = async (key) => (store && store !== achievementStore ? store.get(key) : null);
    let saved = (achievementStore && !demo && (await achievementStore.get(LOGROS_KEY(uid)))) || null;
    if (!saved && achievementStore && !demo) {
      saved = await legacy(LOGROS_KEY(uid));
      if (saved) await achievementStore.set(LOGROS_KEY(uid), saved);
    }
    saved ||= {};
    const { logros, nuevos } = evaluateAchievements(ctx, saved);
    let counts = (achievementStore && (await achievementStore.get(LOGROS_COUNT))) || null;
    if (!counts && achievementStore) {
      counts = (await legacy(LOGROS_COUNT)) || {};
      if (Object.keys(counts).length) await achievementStore.set(LOGROS_COUNT, counts);
    }
    counts ||= {};
    if (nuevos.length && achievementStore && !demo) {
      for (const id of nuevos) {
        counts[id] = (counts[id] || 0) + 1;
        saved[id] = { at: now, serie: counts[id] };
      }
      await achievementStore.set(LOGROS_KEY(uid), saved);
      await achievementStore.set(LOGROS_COUNT, counts);
    }
    if (demo) counts = { ...counts };
    const list = logros.map((l) => ({
      ...l,
      ...(l.conseguido && { at: saved[l.id]?.at ?? now, serie: saved[l.id]?.serie ?? null }),
      socios: counts[l.id] || (l.conseguido ? 1 : 0),
    }));
    return json({ ok: true, logros: list, nuevos, conseguidos: list.filter((l) => l.conseguido).length, total: list.length }, 200);
  } catch (err) {
    log('error', 'logros_fallo', { error: err.message });
    return json({ ok: false, code: 'unavailable' }, 503);
  }
}

// Ballenas: los top traders de OKX (src/ballenas.js), 2 minutos de caché.
const WHALES_CACHE_MS = 2 * 60_000;
let whalesCache = null; // { data, at }

async function whales(request, env, { now, fetchImpl }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  if (depositLocked(session.stats)) return json({ ok: false, code: 'no_deposit' }, 200);
  if (!whalesCache || now - whalesCache.at > WHALES_CACHE_MS) {
    try {
      whalesCache = { data: await fetchTopTraders(fetchImpl), at: now };
    } catch (err) {
      log('aviso', 'mercado_fallo', { fuente: 'ballenas', error: err.message });
      if (!whalesCache) return json({ ok: false, code: 'unavailable' }, 503);
    }
  }
  return json({ ok: true, topTraders: whalesCache.data }, 200);
}

// Administración: se entra con el email y la contraseña de la cuenta master
// (la del dueño, marcada en Supabase). POST /api/admin/login da una sesión de
// administración de 8 horas, firmada aparte (SESSION_SECRET + ':admin'), así
// que una sesión de socio no vale aquí. Tras 5 intentos mal en 15 minutos
// desde una IP, se bloquea un rato.
const digest = (value) => createHash('sha256').update(String(value)).digest();
export const ADMIN_SESSION_HOURS = 8;
const adminSecret = (env) => `${env.SESSION_SECRET}:admin`;

function adminOk(request, env, now) {
  if (!hasSecret(env)) return false;
  const session = readRawSession(readBearer(request), adminSecret(env), now);
  return Boolean(session?.adm && session.acc);
}

// Lo común a las rutas de administración: configurado, sin bloqueo y con sesión.
async function adminGate(request, env, { now, ip, limitStore }) {
  if (!hasSecret(env)) return json({ ok: false, code: 'admin_not_configured' }, 503);
  if (await adminLocked({ ip, secret: env.SESSION_SECRET, now, store: limitStore })) return json({ ok: false, code: 'rate_limited' }, 429, { 'Retry-After': '900' });
  if (!adminOk(request, env, now)) return json({ ok: false, code: 'no_session' }, 401);
  return null;
}

// POST /api/admin/login { email, password } → { token } solo para la cuenta
// master verificada. Cualquier otro caso responde igual (bad_credentials).
function adminLogin(request, env, ctx) {
  return withAccounts(env, ctx, async (c) => {
    if (!hasSecret(env)) return json({ ok: false, code: 'admin_not_configured' }, 503);
    if (await adminLocked({ ip: c.ip, secret: env.SESSION_SECRET, now: c.now, store: c.limitStore })) return json({ ok: false, code: 'rate_limited' }, 429, { 'Retry-After': '900' });
    const body = await readBody(request);
    const email = normalizeEmail(body?.email);
    const account = email ? await c.accounts.byEmail(email) : null;
    const good = account ? await checkPassword(body?.password, account.pass_hash) : await dummyCheck(body?.password);
    if (!account || !good || !account.verified || !account.master) {
      await adminFailure({ ip: c.ip, secret: env.SESSION_SECRET, now: c.now, store: c.limitStore });
      log('aviso', 'admin_login_fallido', {});
      return json({ ok: false, code: 'bad_credentials' }, 401);
    }
    log('info', 'admin_login', {});
    return json({ ok: true, token: createSession({ adm: 1, acc: account.id }, adminSecret(env), c.now, ADMIN_SESSION_HOURS) }, 200);
  });
}

// ───────────────────────── Solicitudes de cashback (src/solicitudes.js)

// GET: el estado de su solicitud (y guarda su depósito y volumen para el
// Excel, como mucho cada 30 min). POST: la solicita; queda «pendiente».
async function cashbackRequest(request, env, ctx) {
  const session = memberSession(request, env, ctx.now);
  if (!session) return json({ ok: false, code: 'no_session' }, 401);
  if (session.demo) {
    if (request.method === 'POST') return json({ ok: false, code: 'demo' }, 200);
    return json({ ok: true, cashback: cashbackState(null) }, 200);
  }
  if (!session.acc) return json({ ok: false, code: 'no_session' }, 401);
  return withAccounts(env, ctx, async (c) => {
    const account = await c.accounts.byId(session.acc);
    if (!account?.verified) return json({ ok: false, code: 'no_session' }, 401);
    // La cuenta master ve la pantalla de un socio aprobado, sin guardar nada.
    if (account.master) return json({ ok: true, cashback: { estado: 'aprobado', solicitado: null, revisado: null, desde: null } }, 200);
    if (account.exchange !== 'lbank') return json({ ok: false, code: 'lbank_only' }, 200);
    if (request.method === 'GET') {
      const saved = Number(account.cb_datos?.at) || 0;
      if (account.cb_estado && c.now - saved >= SNAPSHOT_EVERY_MS && !session.stats?.pending) {
        try {
          await c.accounts.update(account.id, { cb_datos: cashbackSnapshot(session.stats, c.now) });
        } catch (err) {
          if (!(err instanceof AccountsError)) throw err;
          log('aviso', 'cashback_datos_sin_guardar', { error: err.message });
        }
      }
      return json({ ok: true, cashback: cashbackState(account) }, 200);
    }
    // Solicitar: socio de LBANK con nuestro enlace. Si ya está pendiente o
    // aprobado, no cambia nada; si se rechazó, puede volver a pedirlo.
    if (session.stats?.pending) return json({ ok: false, code: 'not_member' }, 200);
    if (account.cb_estado === 'pendiente' || account.cb_estado === 'aprobado') return json({ ok: true, cashback: cashbackState(account) }, 200);
    const row = await c.accounts.update(account.id, { cb_estado: 'pendiente', cb_solicitado_at: iso(c.now), cb_revisado_at: null, cb_desde: null, cb_datos: cashbackSnapshot(session.stats, c.now) });
    if (!row) return json({ ok: false, code: 'unavailable' }, 502);
    c.count?.('cashback:solicitudes');
    log('info', 'cashback_solicitado', { cuenta: account.id });
    return json({ ok: true, cashback: cashbackState(row) }, 200);
  });
}

// Administración de las solicitudes de cashback (sesión de administración).
async function cashbackAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  return withAccounts(env, ctx, async (c) => {
    if (request.method === 'GET') {
      const list = (await c.accounts.cashbackList()).filter((a) => !a.master && a.exchange === 'lbank');
      return json({ ok: true, solicitudes: list.map(adminRow) }, 200);
    }
    const body = await readBody(request);
    const id = typeof body?.id === 'string' && body.id.length <= 64 ? body.id : '';
    const estado = body?.estado;
    if (!id || !CB_STATES.includes(estado)) return json({ ok: false, code: 'bad_action' }, 400);
    const account = await c.accounts.byId(id);
    if (!account?.cb_estado) return json({ ok: false, code: 'not_found' }, 404);
    // Ya está así: no cambia nada (aprobar dos veces no mueve el día de inicio).
    if (account.cb_estado === estado) return json({ ok: true, solicitud: adminRow(account) }, 200);
    const patch =
      estado === 'pendiente'
        ? { cb_estado: 'pendiente', cb_revisado_at: null, cb_desde: null }
        : { cb_estado: estado, cb_revisado_at: iso(c.now), cb_desde: estado === 'aprobado' ? iso(cashbackFrom(c.now)) : null };
    const row = await c.accounts.update(id, patch);
    if (!row) return json({ ok: false, code: 'not_found' }, 404);
    c.count?.(`cashback:${estado}`);
    // Aprobado: correo al socio para que empiece a operar más barato. Si falla,
    // la aprobación se queda hecha; el panel de administración lo dice.
    let correo;
    if (estado === 'aprobado') {
      if (!row.email) correo = 'sin_email';
      else {
        try {
          await mailerOf(env, c)({ to: row.email, ...cashbackApprovedEmail(env, { desde: Date.parse(row.cb_desde) }) });
          correo = 'enviado';
        } catch (err) {
          correo = 'fallo';
          log('aviso', 'email_cashback_aprobado_fallo', { cuenta: id, error: err.message });
        }
      }
    }
    log('info', 'cashback_revisado', { cuenta: id, estado, ...(correo ? { correo } : {}) });
    return json({ ok: true, solicitud: adminRow(row), ...(correo ? { correo } : {}) }, 200);
  });
}

// GET /api/admin/estadisticas?dia=hoy|ayer (sesión de administración): lo
// del informe diario, en directo. 20 segundos de caché por día pedido, para
// que el panel abierto (se actualiza solo) no cargue Supabase.
const LIVE_CACHE_MS = 20_000;
const liveCache = new Map(); // when → { at, data }

// GET /api/admin/kickback?cambio=<ms> (sesión de administración): ¿el 10 % que
// devuelves con tu código vale para todos o solo para los nuevos? (src/kickback.js)
async function kickbackAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  const raw = Number(new URL(request.url).searchParams.get('cambio'));
  const cambio = Number.isFinite(raw) && raw > ctx.now - 30 * 86_400_000 && raw <= ctx.now ? Math.floor(raw) : null;
  const data = await kickbackCheck({ env, fetchImpl: ctx.fetchImpl, now: ctx.now, cambio, ...(ctx.sleep ? { sleep: ctx.sleep } : {}) });
  if (data.errores?.length) log('aviso', 'admin_kickback', { errores: data.errores });
  return json({ ok: true, kickback: data }, 200);
}

// GET /api/admin/revenue?periodo=hoy|1|7|mes|30 (sesión de administración): volumen y
// comisión de tus invitados directos en LBANK y BingX y la suma (src/revenue.js).
async function revenueAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  const q = new URL(request.url).searchParams;
  const periodo = q.get('periodo') || q.get('dias') || '30';
  const data = await revenue({ env, periodo, fetchImpl: ctx.fetchImpl, now: ctx.now, ...(ctx.sleep ? { sleep: ctx.sleep } : {}) });
  for (const ex of ['lbank', 'bingx']) if (data[ex]?.errores?.length) log('aviso', 'admin_revenue', { exchange: ex, errores: data[ex].errores });
  return json({ ok: true, revenue: data }, 200);
}

// GET /api/admin/exchange (sesión de administración): registros, volumen y
// comisiones de tu equipo en LBANK y BingX (src/afiliados.js, 3 min de caché).
async function exchangeAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  return withAccounts(env, ctx, async (c) => {
    const data = await exchangeStats({ env, accounts: c.accounts, fetchImpl: ctx.fetchImpl, now: c.now, ...(ctx.sleep ? { sleep: ctx.sleep } : {}) });
    for (const [ex, part] of [['lbank', data.lbank], ['bingx', data.bingx]]) if (part?.errores?.length) log('aviso', 'admin_exchange', { exchange: ex, errores: part.errores });
    return json({ ok: true, exchange: data }, 200);
  });
}

// GET /api/admin/panel?vista=dia|semana|mes&fecha=AAAA-MM-DD (src/panel.js):
// resumen y socios del periodo. 30 s en memoria por periodo.
const PANEL_CACHE_MS = 30_000;
const panelCache = new Map(); // vista:fecha → { at, data }
async function panelAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  const q = new URL(request.url).searchParams;
  const range = panelRange(q.get('vista'), q.get('fecha'), ctx.now);
  const key = `${range.vista}:${range.fecha}`;
  const hit = panelCache.get(key);
  if (hit && ctx.now - hit.at < PANEL_CACHE_MS) return json({ ok: true, panel: hit.data }, 200, { 'Cache-Control': 'no-store' });
  return withAccounts(env, ctx, async (c) => {
    const data = await adminPanel({ accounts: c.accounts, stats: ctx.stats, store: ctx.store, now: c.now, vista: range.vista, fecha: range.fecha });
    if (panelCache.size > 60) panelCache.clear();
    panelCache.set(key, { at: c.now, data });
    return json({ ok: true, panel: data }, 200, { 'Cache-Control': 'no-store' });
  });
}

// POST /api/admin/correos-prueba { todos, exchange }: manda a REPORT_TO (el
// email del dueño, solo en Netlify) un ejemplo de cada correo de rescate y el
// de «Cashback aprobado» (con LBANK), en una sola llamada a Resend. Uno cada 2 minutos como mucho (el plan gratis
// de Resend da 100 emails al día).
export const SAMPLE_GAP_MS = 2 * 60_000;
let lastSample = 0;
async function sampleAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  if (!env.REPORT_TO || !env.RESEND_API_KEY) return json({ ok: false, code: 'no_destino' }, 503);
  if (ctx.now - lastSample < SAMPLE_GAP_MS) return json({ ok: false, code: 'muy_seguido' }, 429, { 'Retry-After': String(Math.ceil((lastSample + SAMPLE_GAP_MS - ctx.now) / 1000)) });
  const body = (await readBody(request)) || {};
  const samples = sampleEmails(env, { todos: body.todos === true, exchange: body.exchange === 'bingx' ? 'bingx' : 'lbank' });
  // El de «Cashback aprobado» (solo LBANK), como si lo aprobaras ahora.
  if (body.exchange !== 'bingx') {
    const cb = cashbackApprovedEmail(env, { desde: cashbackFrom(ctx.now) });
    samples.push({ ...cb, subject: `[Prueba] Cashback aprobado · ${cb.subject}` });
  }
  const mails = samples.map((m) => ({ to: env.REPORT_TO, ...m }));
  lastSample = ctx.now;
  try {
    await (ctx.batch || resendBatch(env, ctx.fetchImpl))(mails);
  } catch (err) {
    lastSample = 0;
    log('error', 'correos_prueba_fallo', { error: err?.message, n: mails.length });
    ctx.count?.('emails:fallo');
    return json({ ok: false, code: 'unavailable' }, 502);
  }
  log('info', 'correos_prueba', { n: mails.length, exchange: body.exchange === 'bingx' ? 'bingx' : 'lbank' });
  return json({ ok: true, enviados: mails.length }, 200, { 'Cache-Control': 'no-store' });
}

async function statsAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  const when = new URL(request.url).searchParams.get('dia') === 'ayer' ? 'ayer' : 'hoy';
  const hit = liveCache.get(when);
  if (hit && ctx.now - hit.at < LIVE_CACHE_MS) return json({ ok: true, estadisticas: hit.data }, 200);
  return withAccounts(env, ctx, async (c) => {
    const data = await liveStats({ accounts: c.accounts, stats: ctx.stats, now: c.now, when });
    liveCache.set(when, { at: c.now, data });
    return json({ ok: true, estadisticas: data }, 200);
  });
}

// GET /api/admin/uid?uid=LBA…&desde=AAAA-MM-DD (con la clave de admin):
// volumen, comisión, lo pagado y el 10 % de un UID de LBANK (src/consulta.js).
async function uidAdmin(request, env, ctx) {
  const denied = await adminGate(request, env, ctx);
  if (denied) return denied;
  const config = readConfig(env);
  if (!config.apiKey || !config.secretKey) return json({ ok: false, code: 'unavailable' }, 503);
  if (await checkLbankBudget({ now: ctx.now, store: ctx.limitStore })) return json({ ok: false, code: 'busy' }, 503, { 'Retry-After': '60' });
  const url = new URL(request.url);
  // «Le devolvió LBANK»: lo ingresado al socio esos días (como mucho 5 por consulta).
  if (url.searchParams.has('devuelto')) {
    const r = await receivedByDay({ uid: url.searchParams.get('uid'), dias: url.searchParams.get('devuelto'), now: ctx.now, config, fetchImpl: ctx.fetchImpl, ...(ctx.sleep ? { sleep: ctx.sleep } : {}) });
    if (!r.ok) return json(r, 400);
    log('info', 'admin_uid_devuelto', { dias: r.dias.length });
    return json(r, 200);
  }
  try {
    const r = await lookupUid({ uid: url.searchParams.get('uid'), desde: url.searchParams.get('desde'), now: ctx.now, config, fetchImpl: ctx.fetchImpl });
    if (!r.ok) return json(r, 400);
    log('info', 'admin_uid', { dias: r.days.length });
    return json(r, 200);
  } catch (err) {
    if (!(err instanceof LBankError)) throw err;
    log('error', 'lbank_fallo', { donde: 'admin_uid', error: err.message });
    return json({ ok: false, code: 'unavailable' }, 502);
  }
}

function me(request, env, { now }) {
  const session = memberSession(request, env, now);
  if (!session) return json({ ok: false, code: 'no_session' }, 200);
  return json({ ok: true, profile: buildProfile(session, env, now) }, 200);
}

// Rutas de la API y sus métodos. netlify/functions/api.mjs tiene que tener
// las mismas en config.path (lo comprueba test/funciones.test.js).
export const API_ROUTES = { '/api/login': ['POST'], '/api/registro': ['POST'], '/api/verificar': ['POST'], '/api/reenviar': ['POST'], '/api/olvido': ['POST'], '/api/restablecer': ['POST'], '/api/cambiar-uid': ['POST'], '/api/baja': ['POST'], '/api/visita': ['POST'], '/api/error': ['POST'], '/api/salud': ['GET'], '/api/me': ['GET'], '/api/logros': ['GET'], '/api/mercado/mapa': ['GET'], '/api/mercado/scalping': ['GET'], '/api/mercado/intradia': ['GET'], '/api/mercado/noticias': ['GET'], '/api/mercado/calendario': ['GET'], '/api/mercado/ciclo': ['GET'], '/api/mercado/ballenas': ['GET'], '/api/mercado/velas': ['GET'], '/api/directo': ['GET'], '/api/ranking': ['GET'], '/api/ranking/foto': ['GET'], '/api/academia': ['GET'], '/api/cashback': ['GET', 'POST'], '/api/admin/cashback': ['GET', 'POST'], '/api/admin/uid': ['GET'], '/api/admin/login': ['POST'], '/api/admin/estadisticas': ['GET'], '/api/admin/panel': ['GET'], '/api/admin/correos-prueba': ['POST'], '/api/admin/exchange': ['GET'], '/api/admin/kickback': ['GET'], '/api/admin/revenue': ['GET'], '/api/perfil': ['GET', 'POST'] };

export async function handleApi(request, env, options = {}) {
  const start = Date.now();
  let response;
  try {
    response = await route(request, env, options);
  } catch (err) {
    // Nunca se devuelven detalles del error: solo quedan en el registro.
    log('error', 'api_inesperado', { ruta: safePath(request), error: err?.message });
    await track(options.stats, { 'errores:api': 1, 'errores:inesperado': 1 }, options.now);
    response = json({ ok: false, code: 'unavailable' }, 500);
  }
  // Una línea por petición (ruta, método, estado y lo que tardó; ni IP ni datos).
  const estado = response.status;
  log(estado >= 500 ? 'error' : estado === 429 || estado === 403 ? 'aviso' : 'info', 'api', { ruta: safePath(request), metodo: request.method, estado, ms: Date.now() - start });
  // Los registros importantes se guardan en Supabase (netlify/functions/api.mjs).
  if (options.saveLogs) await flushLogs(env, options.fetchImpl || fetch);
  return response;
}

function safePath(request) {
  try {
    return new URL(request.url).pathname.replace(/\/+$/, '').slice(0, 60);
  } catch { // sin log: URL rara: el registro sale sin ruta
    return null;
  }
}

async function route(request, env, { fetchImpl = fetch, now = Date.now(), ip = 'unknown', store = null, limitStore = null, achievementStore = null, photoStore = null, accounts = null, mailer = null, stats = null, sleep = null, batch = null } = {}) {
  const cors = corsHeaders(request, env);
  // Contadores de esta petición (src/estadisticas.js): se guardan al final.
  const counts = {};
  const count = (key, n = 1) => (counts[key] = (counts[key] || 0) + n);
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  const allowed = API_ROUTES[path];

  let response;
  if (!allowed) response = json({ ok: false, code: 'not_found' }, 404);
  else if (request.method === 'OPTIONS') response = new Response(null, { status: 204 });
  else if (!allowed.includes(request.method)) response = json({ ok: false, code: 'method_not_allowed' }, 405, { Allow: allowed.join(', ') });
  else if (!originAllowed(request, env)) response = json({ ok: false, code: 'forbidden' }, 403);
  else if (path === '/api/login') response = await login(request, env, { fetchImpl, now, ip, store, limitStore, accounts, mailer, count });
  else if (path === '/api/registro') response = await register(request, env, { fetchImpl, now, ip, store, limitStore, accounts, mailer, count });
  else if (path === '/api/verificar') response = await verify(request, env, { fetchImpl, now, ip, store, limitStore, accounts, mailer, count });
  else if (path === '/api/reenviar') response = await resendVerify(request, env, { fetchImpl, now, ip, store, limitStore, accounts, mailer, count });
  else if (path === '/api/olvido') response = await forgot(request, env, { fetchImpl, now, ip, store, limitStore, accounts, mailer, count });
  else if (path === '/api/restablecer') response = await resetPassword(request, env, { fetchImpl, now, ip, store, limitStore, accounts, mailer, count });
  else if (path === '/api/cambiar-uid') response = await changeUid(request, env, { fetchImpl, now, ip, store, limitStore, accounts, mailer, count });
  else if (path === '/api/baja') response = await unsubscribe(request, env, { fetchImpl, accounts, count });
  else if (path === '/api/perfil') response = await profile(request, env, { fetchImpl, now, ip, limitStore, accounts, mailer, count, photoStore });
  else if (path === '/api/visita') response = await visit(request, { count });
  else if (path === '/api/error') response = await webError(request, { count, now });
  else if (path === '/api/salud') response = await health(request, env, { fetchImpl, now, accounts, stats });
  else if (path === '/api/logros') response = await achievements(request, env, { now, store, achievementStore: achievementStore ?? store });
  else if (path === '/api/mercado/mapa') response = await heatmap(request, env, { now, fetchImpl });
  else if (path === '/api/mercado/ballenas') response = await whales(request, env, { now, fetchImpl });
  else if (path === '/api/mercado/ciclo') response = await cycle(request, env, { now, fetchImpl });
  else if (path === '/api/mercado/noticias') response = await news(request, env, { now, fetchImpl });
  else if (path === '/api/mercado/calendario') response = await calendar(request, env, { now, fetchImpl });
  else if (path === '/api/academia') response = academia(request, env, { now });
  else if (path === '/api/mercado/scalping') response = await scalping(request, env, { now, fetchImpl });
  else if (path === '/api/mercado/velas') response = await velas(request, env, { now, fetchImpl });
  else if (path === '/api/directo') response = await directo(request, { now, fetchImpl });
  else if (path === '/api/ranking') response = await ranking(request, env, { now, store });
  else if (path === '/api/ranking/foto') response = await rankingPhoto(request, env, { now, store, photoStore });
  else if (path === '/api/mercado/intradia') response = await intradia(request, env, { now, fetchImpl });
  else if (path === '/api/cashback') response = await cashbackRequest(request, env, { fetchImpl, now, accounts, count });
  else if (path === '/api/admin/cashback') response = await cashbackAdmin(request, env, { fetchImpl, now, ip, limitStore, accounts, mailer, count });
  else if (path === '/api/admin/uid') response = await uidAdmin(request, env, { fetchImpl, now, ip, limitStore, sleep });
  else if (path === '/api/admin/estadisticas') response = await statsAdmin(request, env, { fetchImpl, now, ip, limitStore, accounts, stats });
  else if (path === '/api/admin/panel') response = await panelAdmin(request, env, { fetchImpl, now, ip, limitStore, accounts, stats, store });
  else if (path === '/api/admin/correos-prueba') response = await sampleAdmin(request, env, { fetchImpl, now, ip, limitStore, count, batch });
    else if (path === '/api/admin/kickback') response = await kickbackAdmin(request, env, { fetchImpl, now, ip, limitStore, sleep });
    else if (path === '/api/admin/revenue') response = await revenueAdmin(request, env, { fetchImpl, now, ip, limitStore, sleep });
    else if (path === '/api/admin/exchange') response = await exchangeAdmin(request, env, { fetchImpl, now, ip, limitStore, accounts, sleep });
  else if (path === '/api/admin/login') response = await adminLogin(request, env, { now, ip, limitStore, accounts, count });
  else response = me(request, env, { now });

  if (response.status >= 500) {
    count('errores:api');
    count(`errores:api:${path.replace('/api/', '')}`);
    log('error', 'api_error', { ruta: path, estado: response.status });
  }
  await track(stats, counts, now);
  for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
  // También en las respuestas sin cuerpo (204, OPTIONS): las cabeceras de seguridad.
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) if (!response.headers.has(key)) response.headers.set(key, value);
  return response;
}
