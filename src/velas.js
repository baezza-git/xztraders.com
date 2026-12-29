// Velas de futuros perpetuos de OKX para los gráficos de la web (Volume
// Profile, Fibonacci y EMA 200): las pide el servidor, así no dependen de
// desde dónde se conecte el socio (región, bloqueadores, red). Las mismas
// que pedía la web: 300 recientes y `paginas` de 100 más antiguas, con el
// volumen en USDT.
import { log } from './log.js';

const OKX = 'https://www.okx.com/api/v5/market';

// Temporalidades de la web (VP_TFS y FIB_TFS en main.js) → barra de OKX y
// cuánto se guardan en memoria (las mismas para todos los socios).
export const VELAS_TFS = {
  '1m': { bar: '1m', ttl: 10_000 },
  '5m': { bar: '5m', ttl: 20_000 },
  '15m': { bar: '15m', ttl: 30_000 },
  '1H': { bar: '1H', ttl: 30_000 },
  '4H': { bar: '4H', ttl: 60_000 },
  '1D': { bar: '1Dutc', ttl: 120_000 },
};
export const VELAS_MAX_PAGES = 9;

async function okxGet(path, fetchImpl) {
  const res = await fetchImpl(`${OKX}/${path}`, { signal: AbortSignal.timeout(8000) });
  const body = await res.json().catch(() => null);
  if (!body || body.code !== '0' || !Array.isArray(body.data)) throw new Error(`OKX velas: ${body?.msg || res.status}`);
  return body.data;
}

// [[t (s), apertura, máximo, mínimo, cierre, volumen USDT], …] de más antigua a más nueva.
export async function okxBars(coin, tf, pages = 3, fetchImpl = fetch) {
  const inst = `${coin}-USDT-SWAP`;
  const { bar } = VELAS_TFS[tf];
  let rows = await okxGet(`candles?instId=${inst}&bar=${bar}&limit=300`, fetchImpl);
  for (let i = 0; i < pages && rows.length; i++) {
    const older = await okxGet(`history-candles?instId=${inst}&bar=${bar}&limit=100&after=${rows.at(-1)[0]}`, fetchImpl).catch((err) => (log('aviso', 'velas_historial_fallo', { inst, tf, error: err.message }), []));
    if (!older.length) break;
    rows = rows.concat(older);
  }
  const byTime = new Map();
  for (const r of rows) {
    const b = [Number(r[0]) / 1000, Number(r[1]), Number(r[2]), Number(r[3]), Number(r[4]), Number(r[7])];
    if (b.slice(0, 5).every(Number.isFinite) && b[5] >= 0) byTime.set(b[0], b);
  }
  return [...byTime.values()].sort((a, b) => a[0] - b[0]);
}
