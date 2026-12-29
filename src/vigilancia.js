/* ==========================================================================
   Vigilancia (netlify/functions/vigilancia-cron.mjs, cada hora): comprueba
   que todo funciona y, si algo falla, avisa por email a REPORT_TO.

   Mira:
   - la web pública (xztraders.com) responde y es la nuestra;
   - la API responde (/api/salud) con la base de datos y el correo bien;
   - la tarea de correos de la tarde se ejecutó (desde las 19:30 de Madrid);
   - el informe de la mañana salió (desde las 10:30 de Madrid);
   - los errores de hoy (API, web y emails) no se disparan.

   Avisa cuando aparece un problema, lo recuerda cada 6 horas si sigue y avisa
   cuando se arregla. Lo que ya avisó se guarda en Blobs (socios-vigilancia).
   Si el aviso no se puede mandar (el correo es lo que falla), queda en el
   registro y lo ve la vigilancia de GitHub (.github/workflows/vigilancia.yml),
   que manda su propio email desde GitHub.
   ========================================================================== */

import { madridDay } from './estadisticas.js';
import { log } from './log.js';

export const REMIND_MS = 6 * 3_600_000;
export const LIMITS = { 'errores:api': 20, 'errores:web': 30, 'emails:fallo': 1, 'errores:resend': 1 };

const madridHour = (ms) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms).replace(':', '.'));

async function fetchCheck(fetchImpl, url, { timeout = 10_000, json = false } = {}) {
  const start = Date.now();
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'xztraders-vigilancia' }, signal: AbortSignal.timeout(timeout) });
    const body = json ? await res.json().catch(() => null) : await res.text().catch(() => '');
    return { status: res.status, body, ms: Date.now() - start };
  } catch (err) {
    // sin log: se devuelve el error y la vigilancia lo avisa (salud_alerta)
    return { status: 0, error: err?.name || 'error de red', ms: Date.now() - start };
  }
}

/* Comprueba todo y devuelve { problemas: { clave: texto }, detalles }.
   No avisa: eso lo hace runWatch. */
export async function checkAll({ env, fetchImpl = fetch, now = Date.now(), stats = null }) {
  const site = String(env.SITE_URL || 'https://xztraders.com').replace(/\/+$/, '');
  const api = String(env.URL || 'https://xztraders-socios.netlify.app').replace(/\/+$/, '');
  const problemas = {};
  const detalles = {};

  const [web, salud] = await Promise.all([fetchCheck(fetchImpl, `${site}/`), fetchCheck(fetchImpl, `${api}/api/salud`, { json: true })]);
  detalles.web = { estado: web.status, ms: web.ms };
  if (web.status !== 200 || !/xztraders/i.test(web.body || '')) problemas.web = `La web ${site} no responde bien (estado ${web.status || web.error}).`;
  detalles.api = { estado: salud.status, ms: salud.ms, servicios: salud.body?.servicios || null };
  if (!salud.body?.servicios) problemas.api = `La API no responde (estado ${salud.status || salud.error}).`;
  else {
    const sv = salud.body.servicios;
    if (sv.base_datos !== 'ok') problemas.base_datos = `La base de datos (Supabase) no responde (${sv.base_datos}).`;
    if (sv.config !== 'ok') problemas.config = 'Faltan claves en Netlify (SESSION_SECRET o LBANK).';
    if (sv.correo === 'sin_config') problemas.correo = 'El correo (Resend) no está configurado.';
  }

  // Contadores de hoy: tareas que tenían que ejecutarse y errores.
  if (stats) {
    let hoy = null;
    try {
      hoy = await stats.day(madridDay(now));
    } catch { // sin log: queda en «problemas» y la vigilancia lo avisa
      problemas.base_datos ||= 'No se pueden leer las estadísticas de hoy (Supabase).';
    }
    if (hoy) {
      const h = madridHour(now);
      detalles.hoy = Object.fromEntries(Object.entries(hoy).filter(([k]) => /^(errores|emails:fallo|correos:pasadas|informe:enviado|vigilancia)/.test(k)));
      if (h >= 19.5 && !hoy['correos:pasadas']) problemas.correos_tarea = 'La tarea de correos de la tarde no se ha ejecutado hoy.';
      if (h >= 10.5 && !hoy['informe:enviado']) problemas.informe = 'El informe diario de esta mañana no ha salido.';
      const fallos = (hoy['emails:fallo'] || 0) + (hoy['errores:resend'] || 0);
      if (fallos >= LIMITS['emails:fallo']) problemas.correo_fallos = `Hoy han fallado ${fallos} email(s) (Resend). Mira los registros: email_fallo / correos_envio_fallo.`;
      if ((hoy['errores:api'] || 0) >= LIMITS['errores:api']) problemas.api_errores = `La API lleva ${hoy['errores:api']} errores hoy.`;
      if ((hoy['errores:web'] || 0) >= LIMITS['errores:web']) problemas.web_errores = `La web lleva ${hoy['errores:web']} errores de JavaScript hoy.`;
    }
  }
  return { problemas, detalles };
}

/* Decide qué avisar con lo que ya se avisó (state = { clave: { desde, avisado } }).
   Devuelve { nuevos, siguen, arreglados, state }. */
export function diffAlerts(problemas, state = {}, now = Date.now()) {
  const next = {};
  const nuevos = [];
  const siguen = [];
  for (const [k, texto] of Object.entries(problemas)) {
    const prev = state[k];
    if (!prev) {
      nuevos.push(k);
      next[k] = { desde: now, avisado: now, texto };
    } else if (now - prev.avisado >= REMIND_MS) {
      siguen.push(k);
      next[k] = { ...prev, avisado: now, texto };
    } else next[k] = { ...prev, texto };
  }
  const arreglados = Object.keys(state).filter((k) => !problemas[k]);
  return { nuevos, siguen, arreglados, state: next };
}

const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const hora = (ms) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);

export function alertEmail({ nuevos, siguen, arreglados }, problemas, prevState, now) {
  const fallando = [...nuevos, ...siguen];
  const subject = fallando.length ? `⚠️ xztraders.com: ${fallando.length === 1 ? problemas[fallando[0]] : `${fallando.length} problemas`}` : '✅ xztraders.com: todo vuelve a funcionar';
  const lines = [];
  for (const k of nuevos) lines.push(`❌ ${problemas[k]}`);
  for (const k of siguen) lines.push(`❌ Sigue: ${problemas[k]} (desde ${hora(prevState[k]?.desde || now)})`);
  for (const k of arreglados) lines.push(`✅ Arreglado: ${prevState[k]?.texto || k}`);
  const text = `${lines.join('\n')}\n\nVigilancia de xztraders.com (cada hora). Detalles en Netlify → Logs → Functions (vigilancia-cron) y en Supabase (tabla registros).`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">${lines.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join('')}<p style="margin:16px 0 0;color:#666;font-size:13px">Vigilancia de xztraders.com (cada hora). Detalles en Netlify → Logs → Functions (vigilancia-cron) y en Supabase (tabla registros).</p></div>`;
  return { subject, text, html };
}

export async function runWatch({ env, fetchImpl = fetch, now = Date.now(), stats = null, mailer = null, store = null }) {
  const { problemas, detalles } = await checkAll({ env, fetchImpl, now, stats });
  let prev = {};
  try {
    prev = (store && (await store.get('estado'))) || {};
  } catch { /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */ }
  const diff = diffAlerts(problemas, prev, now);
  const caidos = Object.keys(problemas);
  log(caidos.length ? 'error' : 'info', caidos.length ? 'salud_alerta' : 'salud_ok', { problemas: caidos, nuevos: diff.nuevos, arreglados: diff.arreglados, ...detalles }, now);

  let avisado = false;
  if ((diff.nuevos.length || diff.siguen.length || diff.arreglados.length) && mailer && env.REPORT_TO) {
    try {
      await mailer({ to: env.REPORT_TO, ...alertEmail(diff, problemas, prev, now) });
      avisado = true;
    } catch (err) {
      // El correo es lo que falla: se queda sin avisar y se reintenta en la próxima pasada.
      log('error', 'salud_aviso_fallo', { error: err?.message }, now);
    }
  }
  // Si no se pudo avisar, no se marca como avisado (se reintenta en 1 hora).
  const toSave = avisado || !(diff.nuevos.length || diff.siguen.length || diff.arreglados.length) ? diff.state : prev;
  try {
    if (store) await store.set('estado', toSave);
  } catch { /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */ }
  try {
    if (stats) await stats.add({ 'vigilancia:pasadas': 1, ...(caidos.length ? { 'vigilancia:caidas': 1 } : {}) }, now);
  } catch (err) {
    log('aviso', 'estadisticas_fallo', { donde: 'vigilancia', error: err.message });
  }
  return { problemas, detalles, ...diff, avisado };
}

/* Limpieza: borra los registros de más de 30 días (public.registros). */
export async function purgeLogs(env, { fetchImpl = fetch, now = Date.now(), days = 30 } = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return false;
  const key = String(env.SUPABASE_SERVICE_KEY).trim();
  const before = new Date(now - days * 86_400_000).toISOString();
  const res = await fetchImpl(`${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1/registros?ts=lt.${encodeURIComponent(before)}`, {
    method: 'DELETE',
    headers: { apikey: key, Prefer: 'return=minimal', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
    signal: AbortSignal.timeout(8000),
  });
  return res.ok;
}
