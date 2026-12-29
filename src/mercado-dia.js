/* ==========================================================================
   El mercado de ayer para el informe diario: precio de BTC, ETH y SOL en el
   día de Madrid (apertura, cierre, máximo y mínimo; velas de 1 h de OKX,
   /market/history-candles). Datos públicos.
   (Las liquidaciones del mercado se quitaron el 29-12-2026: el dueño quiere
   las de sus socios, que se estiman en src/dinero.js.)
   ========================================================================== */

import { log } from './log.js';

const OKX = 'https://www.okx.com/api/v5';
const TIMEOUT_MS = 8000;
export const MARKET = { coins: ['BTC', 'ETH', 'SOL'] };

async function okx(path, fetchImpl) {
  const res = await fetchImpl(`${OKX}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`OKX: HTTP ${res.status}`);
  const body = await res.json();
  if (String(body?.code) !== '0' || !Array.isArray(body.data)) throw new Error(`OKX: ${String(body?.msg || 'sin datos').slice(0, 80)}`);
  return body.data;
}

// Precio del día: velas de 1 h con inicio en [desde, hasta).
export async function dayPrice(coin, { desde, hasta }, fetchImpl = fetch) {
  const rows = await okx(`/market/history-candles?instId=${coin}-USDT&bar=1H&after=${hasta}&limit=30`, fetchImpl);
  const c = rows
    .map((r) => ({ t: Number(r[0]), o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]) }))
    .filter((r) => r.t >= desde && r.t < hasta && r.o > 0)
    .sort((a, b) => a.t - b.t);
  if (!c.length) throw new Error('OKX: sin velas');
  const open = c[0].o;
  const close = c[c.length - 1].c;
  return { coin, open, close, high: Math.max(...c.map((r) => r.h)), low: Math.min(...c.map((r) => r.l)), cambio: Math.round(((close - open) / open) * 10_000) / 100 };
}

// Todo junto. Lo que falle no sale (el informe se manda igual).
export async function marketDay(range, { fetchImpl = fetch, coins = MARKET.coins } = {}) {
  const precios = [];
  let fallos = 0;
  for (const coin of coins) {
    try {
      precios.push(await dayPrice(coin, range, fetchImpl));
    } catch (err) {
      fallos += 1;
      log('aviso', 'mercado_dia_precio_fallo', { coin, error: err.message });
    }
  }
  return { precios, fallos };
}
