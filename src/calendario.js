/* ==========================================================================
   Lista de respaldo del calendario económico (/socios/calendario/).
   El calendario principal es el widget de Investing.com, pero a veces no carga
   (Investing lo bloquea con su protección contra robots: bloqueadores de
   anuncios, VPN, algunas redes móviles…). Entonces la web enseña esta lista,
   que pide nuestro servidor: las noticias de EE. UU. de importancia alta de la
   semana, del calendario público de Forex Factory (JSON de la semana), con los
   títulos traducidos al español (el mismo traductor que las Noticias).
   Lo pidió el dueño el 29-12-2026: «a veces el calendario de Investing no carga».
   ========================================================================== */

import { log } from './log.js';
import { translateNews } from './noticias.js';

export const CAL = {
  url: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
  cacheMs: 30 * 60_000, // la fuente pide no consultarla a menudo: media hora
  retryMs: 2 * 60_000, // si falla, se reintenta a los 2 min (con la lista de antes)
  timeoutMs: 8_000,
  max: 60,
};

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// Solo EE. UU. (USD) e importancia alta, en orden de hora.
export function parseCalendar(rows) {
  if (!Array.isArray(rows)) throw new Error('Forex Factory: respuesta sin eventos');
  const out = [];
  for (const r of rows) {
    if (r?.country !== 'USD' || r?.impact !== 'High') continue;
    const t = Date.parse(r.date);
    const titulo = text(r.title, 140);
    if (!Number.isFinite(t) || !titulo) continue;
    out.push({ t, titulo, prevision: text(r.forecast, 20) || null, anterior: text(r.previous, 20) || null });
  }
  return out.sort((a, b) => a.t - b.t).slice(0, CAL.max);
}

export async function fetchCalendar(fetchImpl = fetch) {
  const res = await fetchImpl(CAL.url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(CAL.timeoutMs) });
  if (!res.ok) throw new Error(`Forex Factory: HTTP ${res.status}`);
  const body = await res.json().catch(() => null);
  return parseCalendar(body);
}

// Con caché compartida por todos los socios. Si la fuente falla, la lista de
// antes (marcada «vieja»); si no hay ninguna, el error.
let cache = null; // { items, at, okAt }
export const resetCalendar = () => void (cache = null);

export async function getCalendar({ fetchImpl = fetch, now = Date.now() } = {}) {
  if (cache && now - cache.at < (cache.failed ? CAL.retryMs : CAL.cacheMs)) return { items: cache.items, actualizado: cache.okAt, vieja: Boolean(cache.failed) };
  try {
    const raw = await fetchCalendar(fetchImpl);
    const es = await translateNews(raw.map((e) => ({ ...e, headline: e.titulo })), fetchImpl);
    const items = es.map(({ headline, en, ...e }) => ({ ...e, titulo: headline, ...(en ? { en } : {}) }));
    cache = { items, at: now, okAt: now };
    return { items, actualizado: now, vieja: false };
  } catch (err) {
    log('aviso', 'calendario_fuente_fallo', { error: err.message, con_lista_anterior: Boolean(cache) });
    if (!cache) throw err;
    cache = { ...cache, at: now, failed: true };
    return { items: cache.items, actualizado: cache.okAt, vieja: true };
  }
}
