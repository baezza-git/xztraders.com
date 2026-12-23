// Emails automáticos (src/correos.js): función de fondo (hasta 15 minutos) que
// lanza correos-cron.mjs con la clave de mailJobKey (no es pública).
import { timingSafeEqual } from 'node:crypto';
import { blobStore } from '../../src/blobs.js';
import { accountsEnabled, resendMailer, supabaseAccounts } from '../../src/cuentas.js';
import { mailJobKey, runMailJob } from '../../src/correos.js';
import { mailCheck } from '../../src/handler.js';

export default async (request) => {
  const env = process.env;
  const given = Buffer.from(request.headers.get('x-correos-key') || '');
  const expected = Buffer.from(mailJobKey(env));
  if (request.method !== 'POST' || !env.SESSION_SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    console.warn('correos-job: llamada sin clave válida');
    return;
  }
  if (!accountsEnabled(env)) return console.warn('correos-job: faltan Supabase o Resend');
  const volume = blobStore('socios-volumen');
  const store = volume && { get: (k) => volume.get(k).catch(() => null), set: (k, v) => volume.set(k, v).catch(() => {}) };
  const limitStore = blobStore('socios-limites', { consistency: 'strong' });
  try {
    const result = await runMailJob({ env, accounts: supabaseAccounts(env), mailer: resendMailer(env), check: mailCheck(env, { store, limitStore }) });
    console.log(`correos-job: ${JSON.stringify(result)}`);
  } catch (err) {
    console.error(`correos-job: ${err.message}`);
  }
};

export const config = { background: true, path: '/api/correos-job' };
