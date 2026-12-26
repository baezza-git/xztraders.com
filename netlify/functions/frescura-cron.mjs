// Medición temporal (src/frescura.js): cada 2 minutos lanza la función de fondo
// que mira cada cuánto actualizan LBANK y BingX los datos de los socios.
// Se para sola en FRESCURA_HASTA.
import { FRESCURA_HASTA, frescuraKey } from '../../src/frescura.js';
import { log } from '../../src/log.js';

export default async (request, context) => {
  const now = Date.now();
  if (now >= FRESCURA_HASTA) return;
  const res = await fetch(`${context.site?.url || process.env.URL}/api/frescura-job`, {
    method: 'POST',
    headers: { 'x-frescura-key': frescuraKey(process.env) },
  });
  if (res.status !== 202) log('aviso', 'frescura_cron', { estado: res.status });
};

export const config = { schedule: '*/2 * * * *' };
