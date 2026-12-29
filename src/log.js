/* ==========================================================================
   Registros (logs): una línea JSON por suceso, con «nivel» (info, aviso,
   error), «evento» y la hora («ts»). Salen en Netlify (Logs → Functions →
   buscar p. ej. "evento":"correos_fin") y, los que importan (errores, avisos,
   emails, errores de la web y la vigilancia), se guardan también en Supabase
   (tabla public.registros, 30 días) para la revisión diaria.

   Nunca se registran emails, contraseñas ni tokens: solo ids de cuenta,
   códigos y números. Por si acaso, todo lo que se registra pasa por limpiar():
   un email sale como «[email]» y un token o una clave larga como «[oculto]».
   ========================================================================== */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Tokens, claves y firmas: 32 o más caracteres seguidos de base64/hex/base64url.
const SECRET = /\b(?:eyJ[\w-]+\.[\w-]+\.[\w-]+|[A-Za-z0-9_\-+/]{32,}={0,2})/g;
// Los ids de cuenta (UUID) sí se registran.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 300;
const MAX_KEYS = 20;
const SECRET_KEYS = /pass|contrase|token|secret|clave|key|authorization|cookie|firma|sign/i;

export function limpiar(value, depth = 0) {
  if (value == null) return value;
  if (typeof value === 'string') {
    const s = value.replace(EMAIL, '[email]').replace(SECRET, (m) => (UUID.test(m) ? m : '[oculto]'));
    return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth > 3) return '[…]';
  if (Array.isArray(value)) return value.slice(0, MAX_KEYS).map((v) => limpiar(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, MAX_KEYS)) out[k] = SECRET_KEYS.test(k) ? '[oculto]' : limpiar(v, depth + 1);
    return out;
  }
  return String(value);
}

// Lo que se guarda en Supabase: errores, avisos y estos eventos de info.
const KEEP_INFO = /^(email_|web_error|salud_|correos_fin|informe_enviado|admin_login|cashback_)/;
const BUFFER_MAX = 50;
const buffer = [];
// Las peticiones bloqueadas (403/429) y los límites solo en Netlify: si alguien
// ataca, no se llena la base de datos.
const ONLY_ERRORS = new Set(['api', 'limite_bloqueado']);
export const shouldKeep = (nivel, evento) => (ONLY_ERRORS.has(evento) ? nivel === 'error' : nivel === 'error' || nivel === 'aviso' || KEEP_INFO.test(evento));

export function log(nivel, evento, datos = {}, now = Date.now()) {
  const clean = limpiar(datos) || {};
  const entry = { ts: new Date(now).toISOString(), nivel, evento, ...clean };
  const line = JSON.stringify(entry);
  if (nivel === 'error') console.error(line);
  else if (nivel === 'aviso') console.warn(line);
  else console.log(line);
  if (shouldKeep(nivel, evento) && buffer.length < BUFFER_MAX) buffer.push({ ts: entry.ts, nivel, evento, datos: clean });
}

// Lo pendiente de guardar (los tests lo miran) y vaciarlo.
export const pendingLogs = () => buffer.slice();
export const clearLogs = () => void buffer.splice(0);

/* Guardar en Supabase lo acumulado (al final de cada petición y de cada tarea
   programada). Si Supabase falla, no rompe nada: queda en Netlify. */
export async function flushLogs(env, fetchImpl = fetch) {
  if (!buffer.length) return 0;
  const rows = buffer.splice(0);
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SERVICE_KEY || env.SUPABASE_URL === 'mem') return 0;
  const key = String(env.SUPABASE_SERVICE_KEY).trim();
  try {
    const res = await fetchImpl(`${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1/registros`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=minimal', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(rows),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return rows.length;
  } catch (err) {
    // sin log: es el propio registro; avisa por la consola de Netlify
    console.warn(JSON.stringify({ ts: new Date().toISOString(), nivel: 'aviso', evento: 'registros_sin_guardar', filas: rows.length, error: limpiar(err.message) }));
    return 0;
  }
}

/* Envoltorio de cualquier envío de email: cada email queda registrado
   (enviado o fallido, con su asunto y lo que tardó; nunca el destinatario) y
   los fallos suman «emails:fallo». */
export function loggedMailer(mailer, { count, tipo } = {}) {
  return async (mail) => {
    const start = Date.now();
    try {
      const out = await mailer(mail);
      log('info', 'email_enviado', { tipo: tipo || null, asunto: mail?.subject, ms: Date.now() - start });
      return out;
    } catch (err) {
      log('error', 'email_fallo', { tipo: tipo || null, asunto: mail?.subject, error: err?.message, ms: Date.now() - start });
      count?.('emails:fallo');
      throw err;
    }
  };
}
