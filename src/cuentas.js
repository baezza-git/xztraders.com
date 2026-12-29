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

const CASHBACK_COLUMNS = 'id,email,telegram,exchange,uid,master,cb_estado,cb_solicitado_at,cb_revisado_at,cb_desde,cb_datos';
const REPORT_COLUMNS = 'id,email,exchange,uid,verified,master,created_at,verified_at,last_login,mail_optout,mail_stage,mail_stage_prev,mail_stage_at,mail_changed_at,mail_last_at,mail_checked_at,alias,telegram,foto_at,cb_estado';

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
    byId: (id) => one(`id=${eq(id)}`),
    byEmail: (email) => one(`email=${eq(email)}`),
    byVerifyHash: (hash) => one(`verify_hash=${eq(hash)}`),
    byResetHash: (hash) => one(`reset_hash=${eq(hash)}`),
    verifiedByUid: (exchange, uid) => one(`exchange=${eq(exchange)}&uid=${eq(uid)}&verified=is.true`),
    // Emails automáticos (src/correos.js): cuentas confirmadas, sin la master ni
    // las dadas de baja, las que llevan más tiempo sin revisar primero.
    // Informe diario (src/informe.js): todas las cuentas, sin contraseñas ni tokens.
    all: () => call(`?select=${REPORT_COLUMNS}&order=created_at.asc&limit=10000`),
    // Solicitudes de cashback (admin y Excel del informe), las últimas primero.
    cashbackList: () => call(`?select=${CASHBACK_COLUMNS}&cb_estado=not.is.null&order=cb_solicitado_at.desc&limit=5000`),
    forMail: (limit = 1000) => call(`?select=*&verified=is.true&master=is.false&mail_optout=is.false&order=mail_checked_at.asc.nullsfirst&limit=${limit}`),
    // Ranking semanal (src/ranking.js): socios de LBANK confirmados, sin la master. Sin emails.
    forRanking: () => call('?select=id,exchange,uid,alias,verified,master,foto_at&exchange=eq.lbank&verified=is.true&master=is.false&order=created_at.asc&limit=10000'),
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
  // Como el índice socios_alias_unico: el alias, una sola vez (sin distinguir mayúsculas).
  const aliasTaken = (row, ignoreId) => typeof row.alias === 'string' && find((r) => r.id !== ignoreId && typeof r.alias === 'string' && r.alias.toLowerCase() === row.alias.toLowerCase());
  return {
    rows,
    byId: async (id) => clone(rows.get(id) || null),
    byEmail: async (email) => clone(find((r) => r.email === email)),
    byVerifyHash: async (hash) => clone(find((r) => r.verify_hash === hash)),
    byResetHash: async (hash) => clone(find((r) => r.reset_hash === hash)),
    verifiedByUid: async (exchange, uid) => clone(find((r) => r.verified && r.exchange === exchange && r.uid === uid)),
    all: async () => [...rows.values()].map(({ pass_hash, verify_hash, reset_hash, ...r }) => structuredClone(r)),
    cashbackList: async () =>
      [...rows.values()]
        .filter((r) => r.cb_estado)
        .sort((a, b) => (Date.parse(b.cb_solicitado_at) || 0) - (Date.parse(a.cb_solicitado_at) || 0))
        .map(({ pass_hash, verify_hash, reset_hash, ...r }) => structuredClone(r)),
    forRanking: async () =>
      [...rows.values()]
        .filter((r) => r.exchange === 'lbank' && r.verified && r.master !== true)
        .map(({ id, exchange, uid, alias, verified, master, foto_at }) => ({ id, exchange, uid, alias: alias ?? null, verified, master: master === true, foto_at: foto_at ?? null })),
    forMail: async (limit = 1000) =>
      [...rows.values()]
        .filter((r) => r.verified && r.master !== true && r.mail_optout !== true)
        .sort((a, b) => (Date.parse(a.mail_checked_at) || 0) - (Date.parse(b.mail_checked_at) || 0))
        .slice(0, limit)
        .map(clone),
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
      if (uidTaken(merged, id) || ('alias' in patch && aliasTaken(merged, id))) return null;
      rows.set(id, merged);
      return clone(merged);
    },
  };
}

// ---------- Emails (Resend)

export function resendMailer(env, fetchImpl = fetch) {
  const from = env.MAIL_FROM || 'XZ TRADERS <no-reply@xztraders.com>';
  return async ({ to, subject, html, text, headers, attachments }) => {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html, text, ...(headers ? { headers } : {}), ...(attachments?.length ? { attachments } : {}) }),
      // Con adjuntos (el Excel del informe), más tiempo.
      signal: AbortSignal.timeout(attachments?.length ? 20_000 : 8000),
    }).catch((err) => {
      throw new AccountsError(`Resend: ${err?.name || 'error de red'}`);
    });
    if (!res.ok) throw new AccountsError(`Resend: HTTP ${res.status}`);
  };
}

// Varios emails en una sola llamada a Resend (hasta 100; sin adjuntos).
export function resendBatch(env, fetchImpl = fetch) {
  const from = env.MAIL_FROM || 'XZ TRADERS <no-reply@xztraders.com>';
  return async (mails) => {
    const res = await fetchImpl('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(mails.map(({ to, subject, html, text, headers }) => ({ from, to: [to], subject, html, text, ...(headers ? { headers } : {}) }))),
      signal: AbortSignal.timeout(15_000),
    }).catch((err) => {
      throw new AccountsError(`Resend: ${err?.name || 'error de red'}`);
    });
    if (!res.ok) throw new AccountsError(`Resend: HTTP ${res.status}`);
  };
}

export const siteUrl = (env) => String(env.SITE_URL || 'https://xztraders.com').replace(/\/+$/, '');
// El token va detrás de «#»: no llega a ningún servidor ni sale en el Referer.
export const verifyLink = (env, token) => `${siteUrl(env)}/acceso/#verificar=${token}`;
export const resetLink = (env, token) => `${siteUrl(env)}/acceso/#restablecer=${token}`;

// Plantilla de los emails: tablas y estilos en línea (Gmail, Outlook, Apple
// Mail). El logo es un PNG de la web (los emails no muestran SVG).
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// intro: un texto o varios párrafos. points: lista con ✓ (opcional). note:
// aviso aparte (riesgo). unsubscribe: enlace de baja (emails de marketing).
export function layout(env, { preheader, title, intro, button, link, foot, kicker = 'Área de socios', points = [], note = '', unsubscribe = '' }) {
  const site = siteUrl(env);
  const paras = [].concat(intro);
  const font = "font-family:'Geist','Inter',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#000000;${font};color:#f5f5f8;-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#000000">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#000000"><tr><td align="center" style="padding:40px 16px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
<tr><td align="center" style="padding:0 0 28px"><a href="${site}/" style="text-decoration:none"><img src="${site}/assets/img/email-logo-2.png" width="216" height="49" alt="XZ TRADERS" style="display:block;border:0;outline:none;width:216px;height:49px;color:#ffffff;font-size:16px;font-weight:700;letter-spacing:2px"></a></td></tr>
<tr><td style="background:#0f0f14;border:1px solid #23232c;border-radius:20px;overflow:hidden">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="height:3px;line-height:3px;font-size:0;background:#8b7bff;background-image:linear-gradient(90deg,#5b4bdb,#8b7bff,#c3c1ff);border-radius:20px 20px 0 0">&nbsp;</td></tr>
<tr><td style="padding:36px 36px 0;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#a99dff">${esc(kicker)}</td></tr>
<tr><td style="padding:10px 36px 0;font-size:26px;line-height:1.25;font-weight:700;letter-spacing:-0.3px;color:#ffffff">${esc(title)}</td></tr>
${paras.map((p) => `<tr><td style="padding:14px 36px 0;font-size:15.5px;line-height:1.65;color:#b4b4c0">${esc(p)}</td></tr>`).join('\n')}
${points.length ? `<tr><td style="padding:18px 36px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${points.map((p) => `<tr><td width="28" valign="top" style="padding:6px 0;font-size:15px;line-height:1.5;color:#a99dff;font-weight:700">&#10003;</td><td style="padding:6px 0;font-size:15px;line-height:1.5;color:#e4e4ec">${esc(p)}</td></tr>`).join('')}</table></td></tr>` : ''}
<tr><td style="padding:28px 36px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:999px;background:#ececf2">
<a href="${link}" style="display:inline-block;padding:15px 30px;border-radius:999px;background:#ececf2;color:#08080b;font-size:15px;font-weight:700;text-decoration:none;letter-spacing:.2px">${esc(button)}&nbsp;&nbsp;&rarr;</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:14px 36px 0;font-size:13px;line-height:1.6;color:#80808c">${esc(foot)}</td></tr>
${note ? `<tr><td style="padding:16px 36px 0"><div style="padding:12px 14px;border:1px solid #2a2a34;border-radius:12px;background:#121218;font-size:12.5px;line-height:1.6;color:#8c8c98">${esc(note)}</div></td></tr>` : ''}
<tr><td style="padding:24px 36px 0"><div style="height:1px;line-height:1px;font-size:0;background:#23232c">&nbsp;</div></td></tr>
<tr><td style="padding:18px 36px 0;font-size:12px;line-height:1.6;color:#686874">¿El botón no funciona? Copia y pega este enlace en tu navegador:</td></tr>
<tr><td style="padding:4px 36px 32px;font-size:12px;line-height:1.6;word-break:break-all"><a href="${link}" style="color:#a99dff;text-decoration:underline">${link}</a></td></tr>
</table>
</td></tr>
<tr><td style="padding:22px 24px 0;font-size:12px;line-height:1.7;color:#686874;text-align:center">Por seguridad, nunca te pediremos tu contraseña ni las claves de tu exchange.</td></tr>
<tr><td style="padding:10px 24px 0;font-size:12px;line-height:1.7;color:#55555f;text-align:center"><a href="${site}/" style="color:#80808c;text-decoration:none">xztraders.com</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="https://t.me/baezza" style="color:#80808c;text-decoration:none">Soporte</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${site}/privacidad/" style="color:#80808c;text-decoration:none">Privacidad</a></td></tr>
<tr><td style="padding:10px 24px 0;font-size:11px;line-height:1.6;color:#4a4a54;text-align:center">© ${new Date().getUTCFullYear()} XZ TRADERS. ${unsubscribe ? `Te escribimos porque tienes cuenta en xztraders.com. <a href="${unsubscribe}" style="color:#80808c;text-decoration:underline">Dejar de recibir estos emails</a>` : 'Has recibido este email porque se usó esta dirección en xztraders.com.'}</td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [
    `XZ TRADERS · ${kicker}`,
    title,
    ...paras,
    points.map((p) => `✓ ${p}`).join('\n'),
    `${button}: ${link}`,
    foot,
    note,
    'Por seguridad, nunca te pediremos tu contraseña ni las claves de tu exchange.',
    `xztraders.com · Soporte: https://t.me/baezza · Privacidad: ${site}/privacidad/`,
    unsubscribe ? `Dejar de recibir estos emails: ${unsubscribe}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { html, text };
}

export function verifyEmail(env, token) {
  return {
    subject: 'Confirma tu email · XZ TRADERS',
    ...layout(env, {
      preheader: 'Activa tu cuenta de socio de XZ TRADERS con un clic.',
      title: 'Confirma tu email',
      intro: 'Ya casi está. Pulsa el botón para activar tu cuenta de socio de XZ TRADERS y entrar a tu panel.',
      button: 'Activar mi cuenta',
      link: verifyLink(env, token),
      foot: `El enlace caduca en ${VERIFY_HOURS} horas. Si no has creado tú esta cuenta, puedes ignorar este email.`,
    }),
  };
}

export function resetEmail(env, token) {
  return {
    subject: 'Cambia tu contraseña · XZ TRADERS',
    ...layout(env, {
      preheader: 'El enlace para elegir una contraseña nueva caduca en 1 hora.',
      title: 'Cambia tu contraseña',
      intro: 'Has pedido cambiar la contraseña de tu cuenta de XZ TRADERS. Pulsa el botón para elegir una nueva.',
      button: 'Elegir contraseña nueva',
      link: resetLink(env, token),
      foot: `El enlace caduca en ${RESET_HOURS} hora. Si no lo has pedido tú, ignora este email: tu contraseña sigue igual.`,
    }),
  };
}
