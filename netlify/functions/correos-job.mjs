// Emails automáticos (src/correos.js): función de fondo (hasta 15 minutos) que
// lanza correos-cron.mjs con la clave de mailJobKey (no es pública).
import { timingSafeEqual } from 'node:crypto';
import { blobStore } from '../../src/blobs.js';
import { accountsEnabled, resendMailer, supabaseAccounts } from '../../src/cuentas.js';
import { mailJobKey, runMailJob } from '../../src/correos.js';
import { mailCheck } from '../../src/handler.js';
import { supabaseStats } from '../../src/estadisticas.js';
import { flushLogs, log, loggedMailer } from '../../src/log.js';

export default async (request) => {
  const env = process.env;
  const given = Buffer.from(request.headers.get('x-correos-key') || '');
  const expected = Buffer.from(mailJobKey(env));
  if (request.method !== 'POST' || !env.SESSION_SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    log('aviso', 'correos_sin_clave', {});
    return;
  }
  if (!accountsEnabled(env)) return log('error', 'correos_sin_config', { falta: 'Supabase o Resend' });
  const volume = blobStore('socios-volumen');
  const store = volume && { get: (k) => volume.get(k).catch(() => null /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */), set: (k, v) => volume.set(k, v).catch(() => {} /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */) };
  const limitStore = blobStore('socios-limites', { consistency: 'strong' });
  try {
    const result = await runMailJob({ env, accounts: supabaseAccounts(env), mailer: loggedMailer(resendMailer(env), { tipo: 'auto' }), check: mailCheck(env, { store, limitStore }), stats: supabaseStats(env) });
    if (result.pending) log('aviso', 'correos_sin_tiempo', { pendientes: result.pending });
  } catch (err) {
    log('error', 'correos_fallo', { error: err.message });
  }
  await flushLogs(env);
};

export const config = { background: true, path: '/api/correos-job' };
