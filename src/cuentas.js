/* ==========================================================================
   Cuentas de socio: registro con email y contraseña, email verificado.

   - Para entrar, el socio crea una cuenta con su email, una contraseña y su
     UID de LBANK o BingX (registrado con el enlace de XZ TRADERS: se
     comprueba al registrarse, igual que antes al entrar con el UID).
   - Le llega un email (Resend) con un enlace para confirmarlo; hasta
     entonces no puede entrar. «He olvidado mi contraseña» manda otro enlace.
   - Las cuentas se guardan en Supabase (tabla `socios`, ver
     supabase/socios.sql) con la clave de servicio, solo desde la API: la
     tabla tiene RLS sin políticas, así que nadie más puede leerla.
   - Contraseñas con scrypt (sal de 16 bytes). Los enlaces llevan un token
     aleatorio; en la base de datos solo se guarda su SHA-256.

   Variables de entorno (Netlify): SUPABASE_URL, SUPABASE_SERVICE_KEY,
   RESEND_API_KEY, MAIL_FROM (opcional) y SITE_URL (opcional). Sin las tres
   primeras, el registro está apagado y se entra como antes, con el UID.
   ========================================================================== */

import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const VERIFY_HOURS = 48;
export const RESET_HOURS = 1;
export const MAIL_GAP_MS = 60_000; // un email como mucho por minuto y cuenta
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export const accountsEnabled = (env) => Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY && env.RESEND_API_KEY);

// ---------- Datos que manda el socio

export function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length < 6 || email.length > 254) return null;
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/.test(email) ? email : null;
}

export function passwordProblem(value) {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN) return 'password_short';
  if (value.length > PASSWORD_MAX) return 'password_long';
  return null;
}

// ---------- Contraseñas y tokens

const scryptAsync = (password, salt) =>
  new Promise((resolve, reject) => scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))));

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function checkPassword(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash || typeof password !== 'string' || password.length > PASSWORD_MAX) return false;
  const key = await scryptAsync(password, Buffer.from(salt, 'base64url'));
  const expected = Buffer.from(hash, 'base64url');
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Contraseña de mentira para comparar igual cuando el email no existe (mismo tiempo de respuesta).
let dummyHash = null;
export async function dummyCheck(password) {
  dummyHash ??= await hashPassword('xz-no-existe');
  await checkPassword(typeof password === 'string' ? password : '', dummyHash);
  return false;
}

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token) => createHash('sha256').update(String(token)).digest('hex');
export const validToken = (token) => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

// ---------- Supabase (PostgREST con la clave de servicio)

export class AccountsError extends Error {}

export function supabaseAccounts(env, fetchImpl = fetch) {
  const base = `${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1/socios`;
  // Clave nueva (sb_secret_…): solo en «apikey». La antigua (service_role, un JWT): también como Bearer.
  const key = String(env.SUPABASE_SERVICE_KEY).trim();
  const headers = { apikey: key, 'Content-Type': 'application/json', Accept: 'application/json', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
  const call = async (query, init = {}) => {
    const res = await fetchImpl(`${base}${query}`, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(8000) }).catch((err) => {
      throw new AccountsError(`Supabase: ${err?.name || 'error de red'}`);
    });
    if (res.status === 409) return { conflict: true };
    if (!res.ok) throw new AccountsError(`Supabase: HTTP ${res.status}`);
    try {
      const text = await res.text();
      return text ? JSON.parse(text) : [];
    } catch {
      throw new AccountsError('Supabase: respuesta no válida');
    }
  };
  const one = async (query) => {
    const rows = await call(`?select=*&limit=1&${query}`);
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  };
  const eq = (v) => `eq.${encodeURIComponent(v)}`;
  return {
    byEmail: (email) => one(`email=${eq(email)}`),
    byVerifyHash: (hash) => one(`verify_hash=${eq(hash)}`),
    byResetHash: (hash) => one(`reset_hash=${eq(hash)}`),
    verifiedByUid: (exchange, uid) => one(`exchange=${eq(exchange)}&uid=${eq(uid)}&verified=is.true`),
    async insert(row) {
      const out = await call('', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
      if (out.conflict) return null;
      return out[0] || null;
    },
    async update(id, patch) {
      const out = await call(`?id=${eq(id)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
      if (out.conflict) return null;
      return out[0] || null;
    },
  };
}

// La misma interfaz, en memoria (tests y API local de pruebas).
export function memoryAccounts() {
  const rows = new Map();
  let next = 1;
  const find = (fn) => [...rows.values()].find(fn) || null;
  const clone = (r) => (r ? structuredClone(r) : null);
  const uidTaken = (row, ignoreId) => row.verified && find((r) => r.id !== ignoreId && r.verified && r.exchange === row.exchange && r.uid === row.uid);
  return {
    rows,
    byEmail: async (email) => clone(find((r) => r.email === email)),
    byVerifyHash: async (hash) => clone(find((r) => r.verify_hash === hash)),
    byResetHash: async (hash) => clone(find((r) => r.reset_hash === hash)),
    verifiedByUid: async (exchange, uid) => clone(find((r) => r.verified && r.exchange === exchange && r.uid === uid)),
    async insert(row) {
      if (find((r) => r.email === row.email) || uidTaken(row)) return null;
      const r = { id: `acc-${next++}`, verified: false, created_at: new Date().toISOString(), ...row };
      rows.set(r.id, r);
      return clone(r);
    },
    async update(id, patch) {
      const r = rows.get(id);
      if (!r) return null;
      const merged = { ...r, ...patch };
      if (uidTaken(merged, id)) return null;
      rows.set(id, merged);
      return clone(merged);
    },
  };
}

// ---------- Emails (Resend)

export function resendMailer(env, fetchImpl = fetch) {
  const from = env.MAIL_FROM || 'XZ TRADERS <no-reply@xztraders.com>';
  return async ({ to, subject, html, text }) => {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(8000),
    }).catch((err) => {
      throw new AccountsError(`Resend: ${err?.name || 'error de red'}`);
    });
    if (!res.ok) throw new AccountsError(`Resend: HTTP ${res.status}`);
  };
}

const siteUrl = (env) => String(env.SITE_URL || 'https://xztraders.com').replace(/\/+$/, '');
// El token va detrás de «#»: no llega a ningún servidor ni sale en el Referer.
export const verifyLink = (env, token) => `${siteUrl(env)}/acceso/#verificar=${token}`;
export const resetLink = (env, token) => `${siteUrl(env)}/acceso/#restablecer=${token}`;

function layout({ title, intro, button, link, foot }) {
  const html = `<!doctype html><html lang="es"><body style="margin:0;padding:0;background:#000;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#fafafa">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#0e0e12;border:1px solid #26262e;border-radius:16px">
<tr><td style="padding:28px 28px 8px;font-size:15px;font-weight:700;letter-spacing:.04em;color:#a89cff">XZ TRADERS</td></tr>
<tr><td style="padding:8px 28px 0;font-size:22px;font-weight:700;line-height:1.3;color:#fff">${title}</td></tr>
<tr><td style="padding:12px 28px 0;font-size:15px;line-height:1.6;color:#c4c4cc">${intro}</td></tr>
<tr><td style="padding:24px 28px"><a href="${link}" style="display:inline-block;padding:14px 22px;border-radius:12px;background:#fff;color:#000;font-weight:700;font-size:15px;text-decoration:none">${button}</a></td></tr>
<tr><td style="padding:0 28px 8px;font-size:12.5px;line-height:1.6;color:#8a8a94">Si el botón no funciona, copia este enlace en el navegador:<br><span style="word-break:break-all;color:#a89cff">${link}</span></td></tr>
<tr><td style="padding:12px 28px 28px;font-size:12.5px;line-height:1.6;color:#8a8a94">${foot}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${title}\n\n${intro.replace(/<[^>]+>/g, '')}\n\n${button}: ${link}\n\n${foot.replace(/<[^>]+>/g, '')}\n\nXZ TRADERS`;
  return { html, text };
}

export function verifyEmail(env, token) {
  return {
    subject: 'Confirma tu email · XZ TRADERS',
    ...layout({
      title: 'Confirma tu email',
      intro: 'Ya casi está: pulsa el botón para activar tu cuenta de socio de XZ TRADERS y entrar a tu panel.',
      button: 'Activar mi cuenta',
      link: verifyLink(env, token),
      foot: `El enlace caduca en ${VERIFY_HOURS} horas. Si no has creado tú la cuenta, ignora este email.`,
    }),
  };
}

export function resetEmail(env, token) {
  return {
    subject: 'Cambia tu contraseña · XZ TRADERS',
    ...layout({
      title: 'Cambia tu contraseña',
      intro: 'Has pedido cambiar la contraseña de tu cuenta de XZ TRADERS. Pulsa el botón para elegir una nueva.',
      button: 'Elegir contraseña nueva',
      link: resetLink(env, token),
      foot: `El enlace caduca en ${RESET_HOURS} hora. Si no lo has pedido tú, ignora este email: tu contraseña sigue igual.`,
    }),
  };
}
