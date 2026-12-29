/* ==========================================================================
   ¿Está el dueño en directo en YouTube? (GET /api/directo)

   Sin claves: se lee la pestaña «Directos» del canal (DIRECTO.streams), la
   misma página que ve cualquiera. YouTube marca el directo en emisión con
   la etiqueta «LIVE» en su miniatura (badgeStyle
   THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE; en el formato antiguo,
   thumbnailOverlayTimeStatusRenderer.style = LIVE o BADGE_STYLE_TYPE_LIVE_NOW).
   Los programados y los ya emitidos no cuentan. Si YouTube cambia la página
   y no se puede leer, parseLive devuelve null y la web enseña «YouTube».
   ========================================================================== */

export const DIRECTO = {
  streams: 'https://www.youtube.com/@baezza/streams', // de aquí se lee si hay directo
  channel: 'https://www.youtube.com/@baezza/', // adonde lleva el botón «YouTube» si no hay directo
  ttlMs: 2 * 60_000, // cada cuánto se vuelve a mirar YouTube
  failTtlMs: 60_000, // si YouTube falla, se reintenta al minuto
  timeoutMs: 6_000,
};

const VIDEO_ID = /^[\w-]{11}$/;
const LIVE_BADGES = ['THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE', 'BADGE_STYLE_TYPE_LIVE_NOW'];

export const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

// El JSON de la página (ytInitialData), o null.
function initialData(html) {
  if (typeof html !== 'string') return null;
  const start = html.indexOf('ytInitialData = ');
  if (start < 0) return null;
  const from = start + 'ytInitialData = '.length;
  const end = html.indexOf(';</script>', from);
  if (end < 0) return null;
  try {
    return JSON.parse(html.slice(from, end));
  } catch { // sin log: página sin los datos; quien llama lo trata como «sin datos»
    return null;
  }
}

/**
 * De la página de directos del canal: { live: true, videoId } si hay uno en
 * emisión, { live: false } si no, o null si no se puede leer (sin vídeos).
 */
export function parseLive(html) {
  const data = initialData(html);
  if (!data) return null;
  const items = [];
  const walk = (o, depth = 0) => {
    if (!o || typeof o !== 'object' || depth > 60) return;
    if (Array.isArray(o)) {
      for (const v of o) walk(v, depth + 1);
      return;
    }
    for (const key of ['lockupViewModel', 'videoRenderer', 'gridVideoRenderer']) {
      if (o[key] && typeof o[key] === 'object') items.push(o[key]);
    }
    for (const v of Object.values(o)) walk(v, depth + 1);
  };
  walk(data);
  if (!items.length) return null;
  for (const item of items) {
    const id = String(item.contentId || item.videoId || '');
    if (!VIDEO_ID.test(id)) continue;
    const text = JSON.stringify(item);
    if (LIVE_BADGES.some((b) => text.includes(`"${b}"`)) || text.includes('"style":"LIVE"')) return { live: true, videoId: id };
  }
  return { live: false };
}

export async function fetchLive(fetchImpl = fetch) {
  const res = await fetchImpl(DIRECTO.streams, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      'Accept-Language': 'es-ES,es;q=0.9',
      // Sin la pantalla de cookies de YouTube (servidores en Europa).
      Cookie: 'CONSENT=YES+1; SOCS=CAI',
    },
    signal: AbortSignal.timeout(DIRECTO.timeoutMs),
  });
  if (!res.ok) throw new Error(`YouTube ${res.status}`);
  const found = parseLive(await res.text());
  if (!found) throw new Error('YouTube: no se pudo leer la página de directos');
  return found;
}
