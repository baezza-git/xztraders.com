// Emails automáticos según la fase de cada socio (src/correos.js): cada día a
// las 16:07 y 17:07 UTC (17:07 y 18:07 en Madrid en invierno) lanza la función
// de fondo. La segunda pasada solo revisa las cuentas que no dio tiempo a ver.
import { mailJobKey } from '../../src/correos.js';
import { flushLogs, log } from '../../src/log.js';

export default async (request, context) => {
  const res = await fetch(`${context.site?.url || process.env.URL}/api/correos-job`, {
    method: 'POST',
    headers: { 'x-correos-key': mailJobKey(process.env) },
  });
  log(res.status === 202 ? 'info' : 'error', 'correos_cron', { estado: res.status });
  await flushLogs(process.env);
};

export const config = { schedule: '7 16,17 * * *' };
