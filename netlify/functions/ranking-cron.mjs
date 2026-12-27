// Ranking semanal (src/ranking.js): cada hora a las :41 (LBANK actualiza el
// volumen por horas cerradas hacia las :34) lanza la función de fondo.
import { rankingJobKey } from '../../src/ranking.js';
import { flushLogs, log } from '../../src/log.js';

export default async (request, context) => {
  const res = await fetch(`${context.site?.url || process.env.URL}/api/ranking-job`, {
    method: 'POST',
    headers: { 'x-ranking-key': rankingJobKey(process.env) },
  });
  if (res.status !== 202) log('error', 'ranking_cron', { estado: res.status });
  await flushLogs(process.env);
};

export const config = { schedule: '41 * * * *' };
