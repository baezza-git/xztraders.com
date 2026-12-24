// Informe diario por email (src/informe.js): cada día a las 07:37 UTC (08:37
// en Madrid en invierno, 09:37 en verano) con los datos del día anterior.
// Se manda a REPORT_TO (variable de entorno de Netlify).
import { accountsEnabled, resendMailer, supabaseAccounts } from '../../src/cuentas.js';
import { supabaseStats } from '../../src/estadisticas.js';
import { sendReport } from '../../src/informe.js';
import { blobStore } from '../../src/blobs.js';
import { mailCheck } from '../../src/handler.js';
import { log } from '../../src/log.js';

export default async () => {
  const env = process.env;
  if (!env.REPORT_TO) return log('error', 'informe_sin_destino', { falta: 'REPORT_TO' });
  if (!accountsEnabled(env)) return log('error', 'informe_sin_config', { falta: 'Supabase o Resend' });
  try {
    // UID de los registros nuevos: la misma comprobación que la tarea de correos.
    const volume = blobStore('socios-volumen');
    const store = volume && { get: (k) => volume.get(k).catch(() => null), set: (k, v) => volume.set(k, v).catch(() => {}) };
    const check = mailCheck(env, { store, limitStore: blobStore('socios-limites', { consistency: 'strong' }) });
    const r = await sendReport({ env, accounts: supabaseAccounts(env), stats: supabaseStats(env), mailer: resendMailer(env), check });
    log(r.alerts.length ? 'aviso' : 'info', 'informe_enviado', { dia: r.day, socios: r.members, alertas: r.alerts.length });
  } catch (err) {
    log('error', 'informe_fallo', { error: err.message });
  }
};

export const config = { schedule: '37 7 * * *' };
