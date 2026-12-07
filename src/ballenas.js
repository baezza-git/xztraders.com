// Ballenas (/socios/ballenas/): lo que la web no puede pedir desde el navegador
// (OKX no deja leer estas estadísticas desde otra web). Los «top traders» de
// OKX en el perpetuo BTC-USDT: proporción largos/cortos por posiciones (cuánto
// dinero) y por cuentas (cuántos traders), ahora y hace 1 hora.
const OKX_RUBIK = 'https://www.okx.com/api/v5/rubik/stat/contracts';
const TIMEOUT_MS = 8000;

async function series(path, fetchImpl) {
  const res = await fetchImpl(`${OKX_RUBIK}/${path}?instId=BTC-USDT-SWAP&period=5m&limit=13`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`OKX: HTTP ${res.status}`);
  const body = await res.json();
  if (body.code !== '0' || !Array.isArray(body.data)) throw new Error(`OKX: ${body.msg || 'sin datos'}`);
  const list = body.data.map((r) => ({ t: Number(r[0]), ratio: Number(r[1]) })).filter((r) => Number.isFinite(r.t) && r.ratio > 0);
  if (!list.length) throw new Error('OKX: sin datos');
  // OKX da de más nuevo a más antiguo.
  const long = (r) => Math.round((r / (1 + r)) * 1000) / 10;
  return { t: list[0].t, largos: long(list[0].ratio), hace1h: list[12] ? long(list[12].ratio) : null };
}

export async function fetchTopTraders(fetchImpl = fetch) {
  const [posiciones, cuentas] = await Promise.all([series('long-short-position-ratio-contract-top-trader', fetchImpl), series('long-short-account-ratio-contract-top-trader', fetchImpl)]);
  return { posiciones, cuentas };
}
