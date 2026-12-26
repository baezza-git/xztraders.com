// Vigilancia (src/vigilancia.js): cada hora comprueba la web, la API, la base
// de datos, el correo y las tareas diarias, y avisa por email a REPORT_TO si
// algo falla (y cuando se arregla). A las 04:xx UTC borra los registros de más
// de 30 días.
import { blobStore } from '../../src/blobs.js';
import { resendMailer } from '../../src/cuentas.js';
import { supabaseStats } from '../../src/estadisticas.js';
import { flushLogs, log, loggedMailer } from '../../src/log.js';
import { purgeLogs, runWatch } from '../../src/vigilancia.js';

export default async () => {
  const env = process.env;
  const now = Date.now();
  try {
    await runWatch({
      env,
      now,
      stats: supabaseStats(env),
      mailer: env.RESEND_API_KEY ? loggedMailer(resendMailer(env), { tipo: 'vigilancia' }) : null,
      store: blobStore('socios-vigilancia', { consistency: 'strong' }),
    });
    if (new Date(now).getUTCHours() === 4) log((await purgeLogs(env, { now })) ? 'info' : 'aviso', 'registros_limpieza', {});
  } catch (err) {
    log('error', 'vigilancia_fallo', { error: err?.message });
  }
  await flushLogs(env);
};

export const config = { schedule: '23 * * * *' };
