// Informe diario por email (src/informe.js): cada día a las 07:37 UTC (08:37
// en Madrid en invierno, 09:37 en verano) lanza la función de fondo. No lo hace
// aquí: si una función programada tarda unos 15 s, Netlify corta la llamada y la
// repite, y el informe llegaba dos veces.
import { reportJobKey } from '../../src/informe.js';
import { flushLogs, log } from '../../src/log.js';

export default async (request, context) => {
  const res = await fetch(`${context.site?.url || process.env.URL}/api/informe-job`, {
    method: 'POST',
    headers: { 'x-informe-key': reportJobKey(process.env) },
  });
  log(res.status === 202 ? 'info' : 'error', 'informe_cron', { estado: res.status });
  await flushLogs(process.env);
};

export const config = { schedule: '37 7 * * *' };
