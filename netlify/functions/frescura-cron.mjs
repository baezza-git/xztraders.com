// Medición temporal (src/frescura.js): cada 15 minutos, salvo cuando corre el
// torneo (a y 7), lanza la función de fondo que mira cada cuánto actualizan
// LBANK y BingX los datos de los socios. Se para sola en FRESCURA_HASTA.
import { FRESCURA_HASTA, frescuraKey } from '../../src/frescura.js';

export default async (request, context) => {
  if (Date.now() >= FRESCURA_HASTA) return;
  const res = await fetch(`${context.site?.url || process.env.URL}/api/frescura-job`, {
    method: 'POST',
    headers: { 'x-frescura-key': frescuraKey(process.env) },
  });
  console.log(`frescura-cron: ${res.status}`);
};

export const config = { schedule: '22,37,52 * * * *' };
