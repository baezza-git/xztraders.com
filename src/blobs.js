/* ==========================================================================
   Netlify Blobs para las funciones de netlify/functions/: un almacén envuelto
   para que un fallo no tumbe la API (lee null y no escribe, y queda en el
   registro). Solo lo importan las funciones; los tests usan almacenes en memoria.
   ========================================================================== */

import { getStore } from '@netlify/blobs';
import { log } from './log.js';

export function blobStore(name, options = {}) {
  let blobs;
  try {
    blobs = getStore({ name, ...options });
  } catch (err) {
    log('error', 'blobs_no_disponible', { almacen: name, error: err.message });
    return null;
  }
  return {
    async get(key) {
      try {
        return await blobs.get(key, { type: 'json' });
      } catch (err) {
        log('error', 'blobs_lectura_fallo', { almacen: name, error: err.message });
        throw err;
      }
    },
    async set(key, value) {
      try {
        await blobs.setJSON(key, value);
      } catch (err) {
        log('error', 'blobs_escritura_fallo', { almacen: name, error: err.message });
        throw err;
      }
    },
  };
}

