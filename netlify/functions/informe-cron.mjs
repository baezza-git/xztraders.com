// Informe diario por email (src/informe.js): cada día a las 07:37 UTC (08:37
// en Madrid en invierno, 09:37 en verano) con los datos del día anterior.
// Se manda a REPORT_TO (variable de entorno de Netlify).
import { accountsEnabled, resendMailer, supabaseAccounts } from '../../src/cuentas.js';
import { supabaseStats } from '../../src/estadisticas.js';
import { sendReport } from '../../src/informe.js';
import { log } from '../../src/log.js';

export default async () => {
  const env = process.env;
  if (!env.REPORT_TO) return log('error', 'informe_sin_destino', { falta: 'REPORT_TO' });
  if (!accountsEnabled(env)) return log('error', 'informe_sin_config', { falta: 'Supabase o Resend' });
  try {
    const r = await sendReport({ env, accounts: supabaseAccounts(env), stats: supabaseStats(env), mailer: resendMailer(env) });
    log(r.alerts.length ? 'aviso' : 'info', 'informe_enviado', { dia: r.day, socios: r.members, alertas: r.alerts.length });
  } catch (err) {
    log('error', 'informe_fallo', { error: err.message });
  }
};

export const config = { schedule: '37 7 * * *' };
