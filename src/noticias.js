// Noticias de Watcher Guru (https://watcherguru.com/), para la pestaña Noticias
// del área de socios (/socios/noticias/).
//
// Es el mismo feed que usa su web (News Terminal): POST con método QUERY a
// /client-api/news/feed con la definición del feed (pesos por tema). Sin
// cuenta, Watcher Guru da las últimas 48 horas con 5 minutos de retraso.
// No es una API pública documentada: si cambia, la pestaña dice que no hay
// noticias y el resto de la web sigue igual.
//
// Los titulares se traducen al español con el traductor de Google (su versión
// gratuita, sin clave). Cada titular se traduce una vez y se guarda; si el
// traductor falla, se queda en inglés y se reintenta en la siguiente consulta.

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

// ---------- Traducción al español ----------
export const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t';
const TRANSLATE_TIMEOUT_MS = 6000;
const TRANSLATE_CHUNK = 3500; // caracteres por consulta
const TRANSLATIONS_MAX = 3000;
const translations = new Map(); // titular en inglés → en español

export function clearTranslations() {
  translations.clear();
}

// Varios titulares en una consulta, uno por línea; la respuesta trae los
// trozos traducidos en [0][i][0], que unidos mantienen los saltos de línea.
async function translateBatch(lines, fetchImpl) {
  const res = await fetchImpl(TRANSLATE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams({ q: lines.join('\n') }).toString(),
    signal: AbortSignal.timeout(TRANSLATE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Traductor: HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.[0])) throw new Error('Traductor: respuesta rara');
  const out = data[0].map((part) => (typeof part?.[0] === 'string' ? part[0] : '')).join('').split('\n');
  if (out.length !== lines.length) throw new Error('Traductor: no cuadran las líneas');
  return out.map((line) => text(line, 400));
}

// Pone el titular en español (y deja el original en «en»). Nunca falla: lo
// que no se pueda traducir se queda en inglés.
export async function translateNews(items, fetchImpl = fetch) {
  const pending = [...new Set(items.map((n) => n.headline).filter((h) => !translations.has(h)))];
  const chunks = [];
  for (const line of pending) {
    const last = chunks.at(-1);
    if (last && last.join('\n').length + line.length < TRANSLATE_CHUNK) last.push(line);
    else chunks.push([line]);
  }
  for (const chunk of chunks) {
    try {
      const done = await translateBatch(chunk, fetchImpl);
      chunk.forEach((line, i) => {
        if (done[i]) translations.set(line, done[i]);
      });
    } catch (err) {
      console.error(`Noticias: ${err.message}`);
      break;
    }
  }
  while (translations.size > TRANSLATIONS_MAX) translations.delete(translations.keys().next().value);
  return items.map((n) => {
    const es = translations.get(n.headline);
    return es ? { ...n, headline: es, en: n.headline } : n;
  });
}
