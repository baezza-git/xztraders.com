/* ==========================================================================
   Límites contra el abuso de /api/login. Se guardan en Netlify Blobs para
   que valgan en todas las instancias de la función (en memoria, cada
   instancia llevaba su propia cuenta y el límite no se cumplía). Si Blobs
   falla, se cuenta en memoria para no dejar la API sin límites.

   - Por IP: intentos de entrar cada 10 minutos.
   - Por red (/24 en IPv4, /64 en IPv6): lo mismo, más alto. Frena a quien
     va cambiando de IP dentro de un mismo bloque (proxys, IPv6).
   - Por IP: UID distintos al día (frena a quien prueba UID ajenos).
   - Por UID: intentos cada hora (frena ataques repartidos entre IP).
   - Global: comprobaciones en LBANK por minuto, para no agotar la cuota de
     la clave de afiliado (5 peticiones cada 10 s) y tumbar el login. Las
     actualizaciones en segundo plano de los paneles abiertos dejan libres
     REFRESH_RESERVE para quien entra.
   Las IP y los UID se guardan como HMAC con SESSION_SECRET: nunca en claro.
   ========================================================================== */

import { createHmac } from 'node:crypto';

export const LIMITS = {
  ipAttempts: { max: 10, windowMs: 10 * 60_000 },
  // Cuentas de socio (registro, entrar con email, enlaces): su propio cupo por IP.
  accIpAttempts: { max: 30, windowMs: 10 * 60_000 },
  accNetAttempts: { max: 60, windowMs: 10 * 60_000 },
  netAttempts: { max: 25, windowMs: 10 * 60_000 },
  ipUids: { max: 10, windowMs: 24 * 3_600_000 }, // UID que no son socios, por IP y día
  uidAttempts: { max: 20, windowMs: 3_600_000 },
  lbankChecks: { max: 10, windowMs: 60_000 },
  adminFailures: { max: 5, windowMs: 15 * 60_000 },
};
export const REFRESH_RESERVE = 4;

// Cuenta de respaldo en memoria (si Blobs no responde).
const memory = new Map();

export function resetLimits() {
  memory.clear();
}

function memoryStore() {
  return {
    async get(key) {
      return memory.get(key) ?? null;
    },
    async set(key, value) {
      if (memory.size > 10_000) memory.clear();
      memory.set(key, value);
    },
  };
}

// Lee y escribe en Blobs; si falla, pasa a la memoria.
function withFallback(store) {
  const fallback = memoryStore();
  if (!store) return fallback;
  return {
    async get(key) {
      try {
        return await store.get(key);
      } catch { // sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo); sigue con la memoria
        return fallback.get(key);
      }
    },
    async set(key, value) {
      try {
        await store.set(key, value);
      } catch { // sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo); sigue con la memoria
        await fallback.set(key, value);
      }
    },
  };
}

// Bloque de red de una IP: /24 en IPv4 y /64 en IPv6.
export function networkOf(ip) {
  const value = String(ip || '').trim().toLowerCase();
  const v4 = value.match(/^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (value.includes(':')) {
    const [head, tail = ''] = value.split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const groups = value.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
    return `${groups.slice(0, 4).map((g) => g || '0').join(':')}::/64`;
  }
  return value || 'unknown';
}

const hash = (value, secret) => createHmac('sha256', secret).update(String(value)).digest('base64url').slice(0, 32);

// Suma 1 en la ventana actual de `key` y dice si se pasa de `max`.
async function bump(store, key, { max, windowMs }, now) {
  const window = Math.floor(now / windowMs);
  const entry = await store.get(key);
  const count = entry?.w === window ? Number(entry.n) || 0 : 0;
  if (count >= max) return true;
  await store.set(key, { w: window, n: count + 1 });
  return false;
}

/**
 * Antes de comprobar un UID. Devuelve null si puede seguir o el motivo del
 * bloqueo: 'ip' | 'uids' | 'uid'.
 */
export async function checkLoginLimits({ ip, uid, secret, now, store, countIp = true }) {
  const s = withFallback(store);
  const ipKey = hash(ip || 'unknown', secret);
  // countIp false: la IP ya contó en checkEmailLimits (registro).
  if (countIp && (await bump(s, `ip/${ipKey}`, LIMITS.ipAttempts, now))) return 'ip';
  if (countIp && (await bump(s, `net/${hash(networkOf(ip), secret)}`, LIMITS.netAttempts, now))) return 'ip';
  if (!uid) return null;

  // UID distintos que no eran de socios, desde esta IP en el día (recordFailedUid).
  // Los UID ya probados y los de socios no se bloquean.
  const uidKey = hash(uid, secret);
  const { max, windowMs } = LIMITS.ipUids;
  const day = Math.floor(now / windowMs);
  const seen = await s.get(`ipu/${ipKey}`);
  const list = seen?.d === day && Array.isArray(seen.u) ? seen.u : [];
  if (!list.includes(uidKey) && list.length >= max) return 'uids';

  if (await bump(s, `uid/${uidKey}`, LIMITS.uidAttempts, now)) return 'uid';
  return null;
}

// El UID no era de un socio (no registrado, no directo…): cuenta para el
// límite de UID distintos por IP y día.
export async function recordFailedUid({ ip, uid, secret, now, store }) {
  if (!uid) return;
  const s = withFallback(store);
  const ipKey = hash(ip || 'unknown', secret);
  const uidKey = hash(uid, secret);
  const day = Math.floor(now / LIMITS.ipUids.windowMs);
  const seen = await s.get(`ipu/${ipKey}`);
  const list = seen?.d === day && Array.isArray(seen.u) ? seen.u : [];
  if (!list.includes(uidKey)) await s.set(`ipu/${ipKey}`, { d: day, u: [...list, uidKey] });
}

/**
 * Cuentas de socio (registro, entrar con email, enlaces…): un cupo por IP y
 * red aparte del login con UID (cada paso del registro cuenta una vez) y otro
 * por email (no cuenta como un UID distinto).
 */
export async function checkEmailLimits({ ip, email, secret, now, store }) {
  const s = withFallback(store);
  if (await bump(s, `acc/${hash(ip || 'unknown', secret)}`, LIMITS.accIpAttempts, now)) return 'ip';
  if (await bump(s, `accnet/${hash(networkOf(ip), secret)}`, LIMITS.accNetAttempts, now)) return 'ip';
  if (!email) return null;
  if (await bump(s, `mail/${hash(email, secret)}`, LIMITS.uidAttempts, now)) return 'uid';
  return null;
}

// Antes de llamar a LBANK (solo si el resultado no está en caché).
// refresh: actualización en segundo plano, que no puede usar las últimas plazas.
export async function checkLbankBudget({ now, store, refresh = false }) {
  const { max, windowMs } = LIMITS.lbankChecks;
  return bump(withFallback(store), 'global/lbank', { max: refresh ? max - REFRESH_RESERVE : max, windowMs }, now);
}

// Página de administración: 5 intentos mal en 15 minutos por IP.
export async function adminLocked({ ip, secret, now, store }) {
  const { max, windowMs } = LIMITS.adminFailures;
  const entry = await withFallback(store).get(`adm/${hash(ip || 'unknown', secret)}`);
  return entry?.w === Math.floor(now / windowMs) && Number(entry.n) >= max;
}

export async function adminFailure({ ip, secret, now, store }) {
  await bump(withFallback(store), `adm/${hash(ip || 'unknown', secret)}`, LIMITS.adminFailures, now);
}
