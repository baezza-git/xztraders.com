// Medición temporal (src/frescura.js): función de fondo que lanza frescura-cron.mjs
// con la clave de frescuraKey (no es pública). Guarda las filas en public.frescura (Supabase).
import { timingSafeEqual } from 'node:crypto';
import { tournamentStore } from '../../src/blobs.js';
import { supabaseAccounts } from '../../src/cuentas.js';
import { frescuraKey, runFrescura, saveRows } from '../../src/frescura.js';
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
      accounts: env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY ? supabaseAccounts(env) : null,
    });
    if (result.skipped) return;
    await saveRows(env, result.rows);
    log(result.resumen.errores.length ? 'aviso' : 'info', 'frescura', result.resumen);
  } catch (err) {
    log('error', 'frescura_fallo', { error: err.message });
  }
};

export const config = { background: true, path: '/api/frescura-job' };
