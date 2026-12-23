// Torneo semanal: actualiza o cierra semanas con los datos de LBANK (src/torneo/job.js).
// Función de fondo (hasta 15 minutos): ya no corre sola (no hay torneo); la lanzan los
// botones de la página de administración, con la clave de jobKey (no es pública).
import { timingSafeEqual } from 'node:crypto';
import { tournamentStore } from '../../src/blobs.js';
import { jobKey, runJob } from '../../src/torneo/job.js';

export default async (request) => {
  const given = Buffer.from(request.headers.get('x-torneo-key') || '');
  const expected = Buffer.from(jobKey(process.env));
  if (request.method !== 'POST' || !process.env.SESSION_SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    console.warn('torneo-job: llamada sin clave válida');
    return;
  }
  let body = {};
  try {
    body = await request.json();
  } catch {}
  const action = ['auto', 'update', 'close'].includes(body.action) ? body.action : 'auto';
  const store = tournamentStore();
  if (!store) return;
  // runJob no lanza errores (los deja en el estado): así Netlify no lo reintenta solo.
  const result = await runJob({ env: process.env, store, action, force: body.force === true });
  console.log(`torneo-job ${action}: ${JSON.stringify(result)}`);
};

export const config = { background: true, path: '/api/torneo-job' };
