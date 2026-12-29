// Informe diario por email (src/informe.js): función de fondo (hasta 15 minutos)
// que lanza informe-cron.mjs con la clave de reportJobKey (no es pública). Se
// manda a REPORT_TO (variable de entorno de Netlify) una sola vez.
import { timingSafeEqual } from 'node:crypto';
import { accountsEnabled, resendMailer, supabaseAccounts } from '../../src/cuentas.js';
import { supabaseStats } from '../../src/estadisticas.js';
import { reportJobKey, sendReport } from '../../src/informe.js';
import { blobStore } from '../../src/blobs.js';
import { mailCheck } from '../../src/handler.js';
import { flushLogs, log, loggedMailer } from '../../src/log.js';

export default async (request) => {
  const env = process.env;
  const given = Buffer.from(request.headers.get('x-informe-key') || '');
  const expected = Buffer.from(reportJobKey(env));
  if (request.method !== 'POST' || !env.SESSION_SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    log('aviso', 'informe_sin_clave', {});
    return;
  }
  if (!env.REPORT_TO) return log('error', 'informe_sin_destino', { falta: 'REPORT_TO' });
  if (!accountsEnabled(env)) return log('error', 'informe_sin_config', { falta: 'Supabase o Resend' });
  try {
    // UID de los registros nuevos: la misma comprobación que la tarea de correos.
    const volume = blobStore('socios-volumen');
    const store = volume && { get: (k) => volume.get(k).catch(() => null /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */), set: (k, v) => volume.set(k, v).catch(() => {} /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */) };
    const check = mailCheck(env, { store, limitStore: blobStore('socios-limites', { consistency: 'strong' }) });
    const r = await sendReport({ env, accounts: supabaseAccounts(env), stats: supabaseStats(env), mailer: loggedMailer(resendMailer(env), { tipo: 'informe' }), check, store, fetchImpl: fetch });
    log(r.alerts.length ? 'aviso' : 'info', 'informe_enviado', { dia: r.day, socios: r.members, alertas: r.alerts.length });
    // Para la vigilancia (src/vigilancia.js): el informe de hoy ya salió.
    await supabaseStats(env)?.add({ 'informe:enviado': 1 }).catch((err) => log('aviso', 'estadisticas_fallo', { donde: 'informe', error: err.message }));
  } catch (err) {
    log('error', 'informe_fallo', { error: err.message });
  }
  await flushLogs(env);
};

export const config = { background: true, path: '/api/informe-job' };
