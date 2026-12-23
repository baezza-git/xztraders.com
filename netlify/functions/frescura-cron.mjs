// Medición temporal (src/frescura.js): cada 2 minutos lanza la función de fondo
// que mira cada cuánto actualizan LBANK y BingX los datos de los socios.
// No corre de :05 a :14 (el torneo) y se para sola en FRESCURA_HASTA.
import { FRESCURA_HASTA, frescuraKey, torneoWindow } from '../../src/frescura.js';

export default async (request, context) => {
  const now = Date.now();
  if (now >= FRESCURA_HASTA || torneoWindow(now)) return;
  const res = await fetch(`${context.site?.url || process.env.URL}/api/frescura-job`, {
    method: 'POST',
    headers: { 'x-frescura-key': frescuraKey(process.env) },
  });
  if (res.status !== 202) console.log(`frescura-cron: ${res.status}`);
};

export const config = { schedule: '*/2 * * * *' };
