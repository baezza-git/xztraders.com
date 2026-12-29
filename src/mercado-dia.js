/* ==========================================================================
   El mercado de ayer para el informe diario (lo pidió el dueño el
   29-12-2026: «…o alguna liquidación grande»). Datos públicos de OKX:
   - Precio de BTC, ETH y SOL en el día de Madrid: apertura, cierre, máximo y
     mínimo (velas de 1 h, /market/history-candles).
   - Liquidaciones de los perpetuos en USDT (/public/liquidation-orders):
     total de largos y de cortos, cuántas y la más grande. Solo OKX (no es el
     total del mercado) y, si un día hay muchísimas, se cuenta hasta un tope
     de páginas y se dice «al menos».
   Las liquidaciones de los socios en LBANK o BingX no se ven por la API.
   ========================================================================== */

import { log } from './log.js';

const OKX = 'https://www.okx.com/api/v5';
const TIMEOUT_MS = 8000;
export const MARKET = {
  coins: ['BTC', 'ETH', 'SOL'],
  maxPages: 40, // 100 liquidaciones por página
  bigLiquidation: 1_000_000, // USD: «liquidación grande»
};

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

// Liquidaciones del perpetuo <coin>-USDT-SWAP en [desde, hasta), en USD.
export async function dayLiquidations(coin, { desde, hasta }, fetchImpl = fetch, maxPages = MARKET.maxPages) {
  const inst = await okx(`/public/instruments?instType=SWAP&instId=${coin}-USDT-SWAP`, fetchImpl);
  const ctVal = Number(inst[0]?.ctVal);
  if (!(ctVal > 0)) throw new Error('OKX: sin tamaño de contrato');
  const out = { coin, largos: 0, cortos: 0, total: 0, n: 0, mayor: null, grandes: 0, completo: false };
  let after = hasta;
  for (let page = 0; page < maxPages; page++) {
    const data = await okx(`/public/liquidation-orders?instType=SWAP&uly=${coin}-USDT&state=filled&limit=100&after=${after}`, fetchImpl);
    const details = data[0]?.details || [];
    if (!details.length) {
      out.completo = true;
      break;
    }
    let oldest = Infinity;
    for (const d of details) {
      const ts = Number(d.ts || d.time);
      oldest = Math.min(oldest, ts);
      if (!(ts >= desde && ts < hasta)) continue;
      const usd = Number(d.sz) * ctVal * Number(d.bkPx);
      if (!(usd > 0)) continue;
      const side = d.posSide === 'short' ? 'cortos' : 'largos';
      out[side] += usd;
      out.total += usd;
      out.n += 1;
      if (usd >= MARKET.bigLiquidation) out.grandes += 1;
      if (!out.mayor || usd > out.mayor.usd) out.mayor = { usd: Math.round(usd), lado: side === 'cortos' ? 'corto' : 'largo', precio: Number(d.bkPx), ts };
    }
    if (oldest < desde) {
      out.completo = true;
      break;
    }
    if (!(oldest < after)) break; // OKX no avanza: se corta
    after = oldest;
  }
  for (const k of ['largos', 'cortos', 'total']) out[k] = Math.round(out[k]);
  return out;
}

// Todo junto. Lo que falle sale como null (el informe se manda igual).
export async function marketDay(range, { fetchImpl = fetch, coins = MARKET.coins } = {}) {
  const precios = [];
  const liquidaciones = [];
  let fallos = 0;
  for (const coin of coins) {
    try {
      precios.push(await dayPrice(coin, range, fetchImpl));
    } catch (err) {
      fallos += 1;
      log('aviso', 'mercado_dia_precio_fallo', { coin, error: err.message });
    }
    try {
      liquidaciones.push(await dayLiquidations(coin, range, fetchImpl));
    } catch (err) {
      fallos += 1;
      log('aviso', 'mercado_dia_liquidaciones_fallo', { coin, error: err.message });
    }
  }
  const sum = (k) => liquidaciones.reduce((n, l) => n + l[k], 0);
  const mayor = liquidaciones.map((l) => l.mayor && { ...l.mayor, coin: l.coin }).filter(Boolean).sort((a, b) => b.usd - a.usd)[0] || null;
  return {
    precios,
    liquidaciones,
    total: liquidaciones.length ? { largos: sum('largos'), cortos: sum('cortos'), total: sum('total'), n: sum('n'), grandes: sum('grandes'), completo: liquidaciones.every((l) => l.completo) } : null,
    mayor,
    fallos,
  };
}
