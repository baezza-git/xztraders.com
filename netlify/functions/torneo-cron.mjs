// Torneo semanal: cada hora, a y 7 (UTC), lanza la función de fondo, que decide
// si toca la actualización diaria (tras las 19:00 UTC, cuando LBANK ya ha
// publicado el día) o cerrar la semana (el lunes desde las 09:00 de Madrid).
import { jobKey } from '../../src/torneo/job.js';

export default async (request, context) => {
  const url = `${context.site?.url || process.env.URL}/api/torneo-job`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-torneo-key': jobKey(process.env) },
    body: JSON.stringify({ action: 'auto' }),
  });
  console.log(`torneo-cron: ${res.status}`);
};

export const config = { schedule: '7 * * * *' };
