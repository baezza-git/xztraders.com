// Ranking semanal (src/ranking.js): función de fondo (hasta 15 minutos) que
// lanza ranking-cron.mjs con la clave de rankingJobKey (no es pública).
import { timingSafeEqual } from 'node:crypto';
import { blobStore } from '../../src/blobs.js';
import { accountsEnabled, supabaseAccounts } from '../../src/cuentas.js';
import { buildRanking, rankingJobKey } from '../../src/ranking.js';
import { syncBingxVolumes } from '../../src/bingx.js';
import { flushLogs, log } from '../../src/log.js';

export default async (request) => {
  const env = process.env;
  const given = Buffer.from(request.headers.get('x-ranking-key') || '');
  const expected = Buffer.from(rankingJobKey(env));
  if (request.method !== 'POST' || !env.SESSION_SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    log('aviso', 'ranking_sin_clave', {});
    return;
  }
  if (!accountsEnabled(env)) return log('error', 'ranking_fallo', { error: 'Supabase sin configurar' });
  const blobs = blobStore('socios-volumen');
  const store = blobs && { get: (k) => blobs.get(k).catch(() => null /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */), set: (k, v) => blobs.set(k, v) };
  try {
    await buildRanking({ env, accounts: supabaseAccounts(env), store });
  } catch (err) {
    log('error', 'ranking_fallo', { error: err.message });
  }
  // Volumen de los socios de BingX, para el panel de administración.
  try {
    await syncBingxVolumes({ env, accounts: supabaseAccounts(env), store });
  } catch (err) {
    log('error', 'bingx_volumen_fallo', { error: err.message });
  }
  await flushLogs(env);
};

export const config = { background: true, path: '/api/ranking-job' };
