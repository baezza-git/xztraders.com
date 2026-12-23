// Medición temporal (src/frescura.js): función de fondo que lanza frescura-cron.mjs
// con la clave de frescuraKey (no es pública). Deja una línea {"evento":"frescura"}.
import { timingSafeEqual } from 'node:crypto';
import { blobStore, tournamentStore } from '../../src/blobs.js';
import { supabaseAccounts } from '../../src/cuentas.js';
import { frescuraKey, runFrescura } from '../../src/frescura.js';
import { log } from '../../src/log.js';

export default async (request) => {
  const env = process.env;
  const given = Buffer.from(request.headers.get('x-frescura-key') || '');
  const expected = Buffer.from(frescuraKey(env));
  if (request.method !== 'POST' || !env.SESSION_SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) return;
  try {
    const result = await runFrescura({
      env,
      tournamentStore: tournamentStore(),
      limitStore: blobStore('socios-limites', { consistency: 'strong' }),
      accounts: env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY ? supabaseAccounts(env) : null,
    });
    log('info', 'frescura', result);
  } catch (err) {
    log('error', 'frescura_fallo', { error: err.message });
  }
};

export const config = { background: true, path: '/api/frescura-job' };
