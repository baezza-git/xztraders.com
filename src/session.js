/* ==========================================================================
   Sesión del socio: token firmado con HMAC-SHA256 (SESSION_SECRET).
   Guarda el UID, el nivel y el volumen contado, para no volver a llamar a
   LBANK cada vez que se abre la página. Caduca a las SESSION_HOURS horas.
   La web (GitHub Pages) lo guarda y lo manda en la cabecera Authorization:
   no se usan cookies porque la web y la API están en dominios distintos.
   ========================================================================== */

import { createHmac, timingSafeEqual } from 'node:crypto';

export const DEFAULT_SESSION_HOURS = 12;

function sign(value, secret) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

export function createSession(data, secret, now = Date.now(), hours = DEFAULT_SESSION_HOURS) {
  const body = Buffer.from(JSON.stringify({ ...data, exp: now + hours * 3_600_000 })).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

// Devuelve los datos de la sesión o null si no es válida o ha caducado.
export function readSession(token, secret, now = Date.now()) {
  if (!token || !secret) return null;
  const [body, mac] = String(token).split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return typeof data.exp === 'number' && data.exp > now ? data : null;
  } catch { // sin log: token roto o falso: sesión no válida (no es un fallo)
    return null;
  }
}

// Token de la cabecera "Authorization: Bearer <token>".
export function readBearer(request) {
  const header = request.headers.get('Authorization') || '';
  if (header.length > 4096) return null;
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}
