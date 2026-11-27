// Noticias de Watcher Guru (https://watcherguru.com/), para la pestaña Noticias
// del área de socios (/socios/noticias/).
//
// Es el mismo feed que usa su web (News Terminal): POST con método QUERY a
// /client-api/news/feed con la definición del feed (pesos por tema). Sin
// cuenta, Watcher Guru da las últimas 48 horas con 5 minutos de retraso.
// No es una API pública documentada: si cambia, la pestaña dice que no hay
// noticias y el resto de la web sigue igual.

export const NEWS_URL = 'https://watcherguru.com/client-api/news/feed';
const NEWS_TIMEOUT_MS = 8000;
const NEWS_LIMIT = 40;

// Los feeds de su web (Crypto, Finance y All), con los mismos pesos.
export const NEWS_FEEDS = {
  cripto: { crypto: 3.5 },
  finanzas: { crypto: 3, stocks: 1, economy: 1, commodities: 1, business: 0.8, crypto_impact: 1.5, stocks_impact: 0.8, bonds_impact: 0.8, forex_impact: 0.8, commodities_impact: 0.8 },
  todo: { crypto: 3, stocks: 1, economy: 1, commodities: 1, business: 0.8, tech: 1.25, ai: 1.25, politics: 1, geopolitics: 1, science: 0.7, crypto_impact: 1.5, stocks_impact: 0.8, bonds_impact: 0.8, forex_impact: 0.8, commodities_impact: 0.8, significance: 0.4, engagement: 0.6 },
};

const MARKETS = ['crypto', 'stocks', 'bonds', 'forex', 'commodities'];
const DIRECTIONS = ['bullish', 'bearish', 'neutral'];
const IMPACTS = ['low', 'medium', 'high'];

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function safeUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

// Nombre corto de la fuente: el medio (Bloomberg, Reuters…) o la cuenta de X.
function sourceName(alert, sources) {
  const source = sources?.[alert?.sourceId];
  if (source?.code === 'x' || alert?.statement?.source === 'x') return text(alert?.statement?.author, 40) || 'X';
  if (source?.name) return text(source.name, 40);
  const url = safeUrl(alert?.url);
  return url ? new URL(url).hostname.replace(/^www\./, '') : 'Watcher Guru';
}

// Solo lo que pinta la web: titular, hora, fuente, enlace y a qué mercados afecta.
export function parseNews(data) {
  if (!Array.isArray(data?.items)) throw new Error('Watcher Guru: respuesta sin noticias');
  const out = [];
  for (const item of data.items) {
    const headline = text(item?.headline, 300);
    const time = Date.parse(item?.time);
    if (!headline || !Number.isFinite(time)) continue;
    const alerts = Array.isArray(item.alerts) ? item.alerts : [];
    const lead = alerts.find((a) => String(a?.id) === String(item.leadId)) || alerts[0];
    out.push({
      id: text(String(item.id ?? ''), 40),
      time,
      headline,
      url: safeUrl(lead?.url),
      source: sourceName(lead, data.sources),
      more: Math.max(0, alerts.length - 1),
      markets: (Array.isArray(item.markets) ? item.markets : [])
        .filter((m) => MARKETS.includes(m?.market) && DIRECTIONS.includes(m?.direction) && IMPACTS.includes(m?.impact))
        .map((m) => ({ market: m.market, direction: m.direction, impact: m.impact })),
      tickers: (Array.isArray(item.tickers) ? item.tickers : [])
        .filter((t) => typeof t?.symbol === 'string' && /^[A-Z0-9.\-]{1,12}$/.test(t.symbol) && DIRECTIONS.includes(t?.direction))
        .slice(0, 4)
        .map((t) => ({ symbol: t.symbol, direction: t.direction })),
    });
  }
  return out.sort((a, b) => b.time - a.time);
}

export async function fetchNews(feed, fetchImpl = fetch) {
  const weights = NEWS_FEEDS[feed];
  if (!weights) throw new Error('Feed desconocido');
  const res = await fetchImpl(NEWS_URL, {
    method: 'QUERY',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ feed: { q: '', search: '', grouped: true, weights, importance: 0.75 }, limit: NEWS_LIMIT }),
    signal: AbortSignal.timeout(NEWS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Watcher Guru: HTTP ${res.status}`);
  return parseNews(await res.json());
}
