/* ==========================================================================
   Perfil del socio (/socios/perfil/, GET y POST /api/perfil): alias, foto de
   perfil y cambio de contraseña. Solo con la sesión de una cuenta de email
   (acc); la cuenta demo no puede cambiar nada.
   - Alias: en Supabase (socios.alias). En su menú y saludo, y en el Ranking
     semanal (src/ranking.js), que lo ven los demás socios.
   - Telegram (opcional): el usuario de Telegram (@nombre), en Supabase
     (socios.telegram). Solo lo ven el propio socio (Mi perfil) y el dueño
     (administración), para poder escribirle por Telegram. Nunca sale en el
     Ranking ni a otros socios. Lo pidió el dueño el 29-12-2026.
   - Foto: el navegador la recorta y la comprime (256 × 256); aquí solo se
     acepta JPEG, PNG o WebP de verdad (por sus primeros bytes) y de 200 KB
     como mucho. Se guarda en Netlify Blobs (store socios-fotos, v1/<cuenta>).
   - Contraseña: con la actual; la nueva, con las reglas de siempre. Se avisa
     por email de que ha cambiado.
   ========================================================================== */

import { layout, siteUrl } from './cuentas.js';

export const ALIAS_MIN = 2;
export const ALIAS_MAX = 20;
export const PHOTO_MAX_BYTES = 200_000;
// El cuerpo de POST /api/perfil: la foto en base64 ocupa un 33 % más.
export const PROFILE_BODY_MAX = 300_000;
export const photoKey = (accountId) => `v1/${accountId}`;

/**
 * Alias limpio: sin espacios de más, de 2 a 20 caracteres, solo letras,
 * números, espacio, punto, guion y guion bajo. '' o null → null (sin alias).
 * Devuelve undefined si no vale.
 */
export function cleanAlias(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const alias = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!alias) return null;
  if (alias.length < ALIAS_MIN || alias.length > ALIAS_MAX) return undefined;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(alias)) return undefined;
  return alias;
}

/**
 * Usuario de Telegram limpio: «@nombre». Vale con o sin @ y con el enlace
 * t.me/nombre. Reglas de Telegram: de 5 a 32 caracteres, letras (sin acentos),
 * números y guion bajo; empieza por letra. '' o null → null (sin Telegram).
 * Devuelve undefined si no vale.
 */
export function cleanTelegram(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const name = value.trim().replace(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//i, '').replace(/^@/, '').replace(/\/+$/, '');
  if (!name) return null;
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(name)) return undefined;
  return `@${name}`;
}

const MAGIC = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
};

/**
 * Foto en data URL (data:image/jpeg;base64,…). Devuelve { type, data } (data
 * en base64) o un código de error: 'photo_type' o 'photo_big'.
 */
export function parsePhoto(value) {
  const m = typeof value === 'string' && value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) return { error: 'photo_type' };
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > PHOTO_MAX_BYTES) return { error: 'photo_big' };
  if (bytes.length < 64 || !MAGIC[m[1]](bytes)) return { error: 'photo_type' };
  return { type: m[1], data: bytes.toString('base64') };
}

export const photoUrl = (photo) => (photo?.type && photo?.data ? `data:${photo.type};base64,${photo.data}` : null);

// Lo que ve el socio en su perfil (nada de contraseñas ni tokens).
export function profileOf(account, photo) {
  return {
    alias: account.alias || null,
    telegram: account.telegram || null,
    email: account.email,
    exchange: account.exchange === 'bingx' ? 'bingx' : 'lbank',
    uid: account.uid,
    desde: account.created_at || null,
    foto: photoUrl(photo),
  };
}

export function passwordChangedEmail(env) {
  return {
    subject: 'Tu contraseña ha cambiado · XZ TRADERS',
    ...layout(env, {
      preheader: 'La contraseña de tu cuenta de XZ TRADERS se acaba de cambiar.',
      title: 'Tu contraseña ha cambiado',
      intro: 'Acabas de cambiar la contraseña de tu cuenta de XZ TRADERS desde tu perfil. A partir de ahora, entra con la nueva.',
      button: 'Ir a mi perfil',
      link: `${siteUrl(env)}/socios/perfil/`,
      foot: 'Si no has sido tú, cámbiala ya con «¿Olvidaste tu contraseña?» en la página de acceso y escríbenos a Soporte.',
    }),
  };
}
