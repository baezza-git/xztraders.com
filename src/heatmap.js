/* ==========================================================================
   Mapa de calor de liquidaciones (estimado), como el de Coinglass, con datos
   públicos de OKX (futuros perpetuos USDT):
   - Cada vela, las posiciones nuevas son la subida del interés abierto más
     una parte del volumen (posiciones que cambian de manos).
   - Se reparten entre apalancamientos habituales (10x a 100x), mitad largos y
     mitad cortos, y se calcula a qué precio se liquidaría cada una.
   - Esos niveles siguen «calientes» hasta que el precio los toca: entonces se
     liquidan y desaparecen.
   El resultado es una rejilla tiempo × precio (0–255 en base64), las velas,
   los niveles clave de ahora (arriba, cortos; abajo, largos) y un resumen.
   Es un modelo: indica dónde es probable que haya liquidaciones, no las garantiza.
   ========================================================================== */

import { COINS } from './monedas.js';

export const HEATMAP_COINS = COINS;
export const HEATMAP_RANGES = {
  '12h': { bar: '5m', period: '5m', count: 144 },
  '24h': { bar: '5m', period: '5m', count: 288 },
  '3d': { bar: '1H', period: '1H', count: 72 },
  '7d': { bar: '1H', period: '1H', count: 168 },
};
const LEVERAGE = [
  [10, 0.25],
  [25, 0.3],
  [50, 0.25],
  [100, 0.2],
];
const MAINTENANCE = 0.004; // margen de mantenimiento aproximado
const VOLUME_SHARE = 0.05; // parte del volumen que son posiciones nuevas aunque el interés abierto no suba
const BINS = 160;
const OKX = 'https://www.okx.com/api/v5';

async function okx(path, fetchImpl) {
  const res = await fetchImpl(`${OKX}${path}`, { signal: AbortSignal.timeout(8000) });
  const body = await res.json();
  if (body.code !== '0' || !Array.isArray(body.data)) throw new Error(`OKX ${path}: ${body.msg || res.status}`);
  return body.data;
}

// Velas [ts, o, h, l, c, …] y serie de interés abierto [ts, oi USD, volumen USD], de la más antigua a la última.
export async function fetchMarket(coin, range, fetchImpl = fetch) {
  const r = HEATMAP_RANGES[range];
  const candles = (await okx(`/market/candles?instId=${coin}-USDT-SWAP&bar=${r.bar}&limit=${r.count}`, fetchImpl))
    .map((c) => ({ ts: Number(c[0]), o: Number(c[1]), h: Number(c[2]), l: Number(c[3]), c: Number(c[4]), vol: Number(c[7]) }))
    .reverse();
  const oi = (await okx(`/rubik/stat/contracts/open-interest-volume?ccy=${coin}&period=${r.period}`, fetchImpl))
    .map((x) => ({ ts: Number(x[0]), oi: Number(x[1]), vol: Number(x[2]) }))
    .reverse();
  return { candles, oi };
}

/**
 * Modelo: candles (antigua → última) y oi (serie de interés abierto). Devuelve
 * { lo, hi, bins, cols, max, grid (base64, cols × bins, fila 0 = precio más bajo),
 *   price, levels: { above: [...], below: [...] }, summary }.
 */
export function buildHeatmap({ candles, oi }, bins = BINS) {
  const price = candles.at(-1).c;
  const lowest = Math.min(...candles.map((c) => c.l));
  const highest = Math.max(...candles.map((c) => c.h));
  const lo = Math.min(lowest, price * 0.92);
  const hi = Math.max(highest, price * 1.08);
  const step = (hi - lo) / bins;
  const binOf = (p) => Math.floor((p - lo) / step);
  const oiAt = new Map(oi.map((x) => [x.ts, x.oi]));

  const active = []; // { bin, size, long, p }
  const cols = candles.length;
  const values = new Float64Array(cols * bins);
  let prevOi = null;
  for (let t = 0; t < cols; t++) {
    const c = candles[t];
    // 1. El precio de esta vela liquida los niveles que toca.
    for (let i = active.length - 1; i >= 0; i--) {
      const lv = active[i];
      if ((lv.long && c.l <= lv.p) || (!lv.long && c.h >= lv.p)) active.splice(i, 1);
    }
    // 2. Lo que sigue abierto se pinta en esta columna.
    for (const lv of active) values[t * bins + lv.bin] += lv.size;
    // 3. Posiciones nuevas de esta vela: quedan abiertas desde la siguiente.
    const o = oiAt.get(c.ts);
    const delta = o != null && prevOi != null ? Math.max(0, o - prevOi) : 0;
    if (o != null) prevOi = o;
    const fresh = delta + c.vol * VOLUME_SHARE;
    if (!(fresh > 0)) continue;
    const entry = (c.h + c.l + c.c) / 3;
    for (const [lev, share] of LEVERAGE) {
      const half = (fresh * share) / 2;
      const longP = entry * (1 - 1 / lev + MAINTENANCE);
      const shortP = entry * (1 + 1 / lev - MAINTENANCE);
      for (const [p, long] of [
        [longP, true],
        [shortP, false],
      ]) {
        const bin = binOf(p);
        if (bin >= 0 && bin < bins) active.push({ bin, size: half, long, p });
      }
    }
  }

  let max = 0;
  for (const v of values) if (v > max) max = v;
  const bytes = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) bytes[i] = max ? Math.round((values[i] / max) * 255) : 0;

  // Niveles de ahora (última columna), agrupados de 3 en 3 franjas.
  const last = values.subarray((cols - 1) * bins, cols * bins);
  const group = 3;
  const clusters = [];
  for (let b = 0; b < bins; b += group) {
    let size = 0;
    for (let k = b; k < Math.min(bins, b + group); k++) size += last[k];
    if (size > 0) clusters.push({ price: lo + (b + group / 2) * step, size });
  }
  const pct = (p) => ((p - price) / price) * 100;
  const above = clusters.filter((x) => x.price > price).sort((a, b) => b.size - a.size).slice(0, 4).sort((a, b) => b.price - a.price);
  const below = clusters.filter((x) => x.price < price).sort((a, b) => b.size - a.size).slice(0, 4).sort((a, b) => b.price - a.price);
  const shorts = active.filter((x) => !x.long).reduce((a, x) => a + x.size, 0);
  const longs = active.filter((x) => x.long).reduce((a, x) => a + x.size, 0);
  const round = (x) => x && { price: Number(x.price.toPrecision(8)), size: Math.round(x.size), pct: Math.round(pct(x.price) * 100) / 100 };
  // Imán: el precio suele ir a por la zona con más liquidaciones que tiene cerca.
  // Puntuación = tamaño / (distancia en % + 1): pesa más el tamaño, y lo que
  // está pegado al precio (menos de un 0,3 %) no cuenta, porque ya está ahí.
  const score = (x) => x.size / (Math.abs(pct(x.price)) + 1);
  const best = (list) => list.reduce((m, x) => (!m || score(x) > score(m) ? x : m), null);
  const away = clusters.filter((x) => Math.abs(pct(x.price)) >= 0.3);
  const zoneAbove = best(away.filter((x) => x.price > price));
  const zoneBelow = best(away.filter((x) => x.price < price));
  const target = zoneAbove && zoneBelow ? (score(zoneAbove) >= score(zoneBelow) ? zoneAbove : zoneBelow) : zoneAbove || zoneBelow;

  return {
    lo,
    hi,
    bins,
    cols,
    max: Math.round(max),
    grid: Buffer.from(bytes).toString('base64'),
    price,
    candles: candles.map((c) => [c.ts, c.o, c.h, c.l, c.c]),
    levels: { above: above.map(round), below: below.map(round) },
    // Zonas a destacar: la más fuerte de cortos (arriba), la de largos (abajo) y el imán.
    zones: { above: round(zoneAbove), below: round(zoneBelow), target: target && { ...round(target), side: target.price > price ? 'above' : 'below' } },
    summary: { total: Math.round(longs + shorts), longs: Math.round(longs), shorts: Math.round(shorts), biggest: Math.round(Math.max(0, ...clusters.map((x) => x.size))) },
  };
}
