/* ==========================================================================
   Netlify Blobs para las funciones de netlify/functions/: un almacén envuelto
   para que un fallo no tumbe la API (lee null y no escribe, y queda en el
   registro). Solo lo importan las funciones; los tests usan almacenes en memoria.
   ========================================================================== */

import { getStore } from '@netlify/blobs';

export function blobStore(name, options = {}) {
  let blobs;
  try {
    blobs = getStore({ name, ...options });
  } catch (err) {
    console.error(`Blobs ${name} no disponible: ${err.message}`);
    return null;
  }
  return {
    async get(key) {
      try {
        return await blobs.get(key, { type: 'json' });
      } catch (err) {
        console.error(`Blobs ${name} get: ${err.message}`);
        throw err;
      }
    },
    async set(key, value) {
      try {
        await blobs.setJSON(key, value);
      } catch (err) {
        console.error(`Blobs ${name} set: ${err.message}`);
        throw err;
      }
    },
  };
}

// Torneo semanal: semanas publicadas, listas con UID completos y estado (consistencia fuerte).
export const tournamentStore = () => blobStore('socios-torneo', { consistency: 'strong' });
