// «YouTube» / «EN DIRECTO» del área de socios: GET /api/directo
// (src/directo.js). Cómo se lee la página de directos de YouTube (el directo
// en emisión, los programados y los ya emitidos), la caché de 2 minutos, qué
// pasa si YouTube falla o cambia la página (nunca un «EN DIRECTO» falso) y la
// seguridad (solo enlaces de YouTube, vídeo con formato válido).
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { API_ROUTES, handleApi, resetState } from '../src/handler.js';
import { DIRECTO, fetchLive, parseLive, watchUrl } from '../src/directo.js';
import { pendingLogs } from '../src/log.js';

const ENV = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const NOW = Date.UTC(2026, 11, 27, 18);
const STREAMS = 'https://www.youtube.com/@baezza/streams';
const CHANNEL = 'https://www.youtube.com/@baezza/';

// Una pieza de la pestaña «Directos», como la da YouTube (lockupViewModel).
const lockup = (id, badge = 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT', extra = {}) => ({
  richItemRenderer: {
    content: {
      lockupViewModel: {
        contentId: id,
        contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
        contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: badge.endsWith('LIVE') ? 'EN DIRECTO' : '1:02:03', badgeStyle: badge } }] } }] } },
        ...extra,
      },
    },
  },
});
// La página entera: el JSON va en «var ytInitialData = {...};</script>».
const page = (items) => `<!DOCTYPE html><html><head><script>var ytInitialData = ${JSON.stringify({ contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { richGridRenderer: { contents: items } } } }] } } })};</script></head><body></body></html>`;
const OFF = page([lockup('aaaaaaaaaa1'), lockup('aaaaaaaaaa2')]);
const LIVE = page([lockup('LiVe_-12345', 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE'), lockup('aaaaaaaaaa2')]);

function fakeYoutube(body = OFF, { status = 200, calls = [], fail = false } = {}) {
  return async (url, opts) => {
    calls.push({ url, opts });
    if (fail) throw new Error('red caída');
    return new Response(typeof body === 'function' ? body() : body, { status, headers: { 'Content-Type': 'text/html' } });
  };
}
const call = ({ now = NOW, fetchImpl = fakeYoutube(), method = 'GET', origin = 'https://xztraders.com' } = {}) =>
  handleApi(new Request('https://xztraders-socios.netlify.app/api/directo', { method, headers: origin ? { Origin: origin } : {} }), ENV, { now, fetchImpl }).then(async (r) => ({ status: r.status, headers: r.headers, body: r.status === 204 ? null : await r.json() }));

beforeEach(() => resetState());

describe('parseLive: leer la pestaña «Directos» de YouTube', () => {
  it('sin directo en emisión (solo emitidos): no en directo', () => {
    assert.deepEqual(parseLive(OFF), { live: false });
  });

  it('con la etiqueta LIVE: en directo, con su vídeo', () => {
    assert.deepEqual(parseLive(LIVE), { live: true, videoId: 'LiVe_-12345' });
    // Aunque no sea el primero de la lista.
    assert.deepEqual(parseLive(page([lockup('aaaaaaaaaa1'), lockup('bbbbbbbbbb2', 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE')])), { live: true, videoId: 'bbbbbbbbbb2' });
  });

  it('un directo programado (aún no ha empezado) no cuenta', () => {
    const upcoming = lockup('cccccccccc3', 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT', { upcomingEventData: { startTime: '1798400000' } });
    assert.deepEqual(parseLive(page([upcoming, lockup('aaaaaaaaaa1')])), { live: false });
  });

  it('el formato antiguo de YouTube también vale (videoRenderer con LIVE o LIVE_NOW)', () => {
    const old = (id, overlay) => ({ videoRenderer: { videoId: id, thumbnailOverlays: [overlay] } });
    assert.deepEqual(parseLive(page([old('dddddddddd4', { thumbnailOverlayTimeStatusRenderer: { text: { runs: [{ text: 'EN DIRECTO' }] }, style: 'LIVE' } })])), { live: true, videoId: 'dddddddddd4' });
    assert.deepEqual(parseLive(page([{ gridVideoRenderer: { videoId: 'eeeeeeeeee5', badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW' } }] } }])), { live: true, videoId: 'eeeeeeeeee5' });
    assert.deepEqual(parseLive(page([old('ffffffffff6', { thumbnailOverlayTimeStatusRenderer: { style: 'DEFAULT' } })])), { live: false });
  });

  it('si YouTube cambia la página o no hay nada que leer: null (no se sabe)', () => {
    for (const html of ['', '<html>sin datos</html>', 'var ytInitialData = {roto;</script>', 'var ytInitialData = {"a":1}', page([]), page([{ otraCosa: { contentId: 'aaaaaaaaaa1' } }]), null, undefined, 42, {}]) {
      assert.equal(parseLive(html), null, String(html).slice(0, 40));
    }
  });

  it('seguridad: un vídeo con formato raro no se usa (ni para el enlace)', () => {
    for (const id of ['', 'corto', 'javascript:x', 'aaaaaaaaaa1"><script>', '../../evil01', 'aaaaaaaaaaaa1']) {
      assert.deepEqual(parseLive(page([lockup(id, 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE')])), { live: false }, id);
    }
    assert.equal(watchUrl('LiVe_-12345'), 'https://www.youtube.com/watch?v=LiVe_-12345');
  });

  it('una página muy anidada no se cuelga', () => {
    let deep = lockup('aaaaaaaaaa1', 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE');
    for (let i = 0; i < 200; i++) deep = { x: [deep] };
    assert.doesNotThrow(() => parseLive(page([deep])));
  });
});

describe('fetchLive: la petición a YouTube', () => {
  it('pide la pestaña de directos del canal, sin la pantalla de cookies y con tiempo límite', async () => {
    const calls = [];
    assert.deepEqual(await fetchLive(fakeYoutube(LIVE, { calls })), { live: true, videoId: 'LiVe_-12345' });
    assert.equal(calls[0].url, STREAMS);
    assert.equal(DIRECTO.streams, STREAMS);
    assert.equal(DIRECTO.channel, CHANNEL); // sin directo, el botón lleva al canal
    assert.match(calls[0].opts.headers.Cookie, /CONSENT=YES/);
    assert.match(calls[0].opts.headers['Accept-Language'], /^es/);
    assert.ok(calls[0].opts.signal instanceof AbortSignal);
  });

  it('YouTube con error o una página ilegible: lanza (no inventa)', async () => {
    await assert.rejects(fetchLive(fakeYoutube(OFF, { status: 429 })), /429/);
    await assert.rejects(fetchLive(fakeYoutube('<html>consent</html>')), /no se pudo leer/);
    await assert.rejects(fetchLive(fakeYoutube(OFF, { fail: true })), /red caída/);
  });
});

describe('/api/directo', () => {
  it('está en las rutas, solo GET y sin sesión', async () => {
    assert.deepEqual(API_ROUTES['/api/directo'], ['GET']);
    assert.equal((await call({ method: 'POST' })).status, 405);
    const r = await call();
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, live: false, url: CHANNEL });
  });

  it('en directo: el enlace va al directo', async () => {
    const r = await call({ fetchImpl: fakeYoutube(LIVE) });
    assert.deepEqual(r.body, { ok: true, live: true, url: 'https://www.youtube.com/watch?v=LiVe_-12345' });
    // El navegador puede guardarlo un minuto.
    assert.equal(r.headers.get('Cache-Control'), 'public, max-age=60');
  });

  it('YouTube se mira como mucho cada 2 minutos', async () => {
    const calls = [];
    let html = OFF;
    const fetchImpl = fakeYoutube(() => html, { calls });
    assert.equal((await call({ fetchImpl })).body.live, false);
    html = LIVE; // empieza el directo
    assert.equal((await call({ fetchImpl, now: NOW + 60_000 })).body.live, false, 'aún en caché');
    assert.equal(calls.length, 1);
    assert.equal((await call({ fetchImpl, now: NOW + DIRECTO.ttlMs })).body.live, true, 'a los 2 minutos ya sale');
    assert.equal(calls.length, 2);
    html = OFF; // termina
    assert.equal((await call({ fetchImpl, now: NOW + 2 * DIRECTO.ttlMs })).body.live, false);
  });

  it('si YouTube falla: «no en directo» (nunca un EN DIRECTO falso), reintenta al minuto y avisa una vez cada 30 min', async () => {
    const calls = [];
    let mode = 'live';
    const fetchImpl = async (url, opts) => {
      calls.push(url);
      if (mode === 'fail') throw new Error('timeout');
      if (mode === 'raro') return new Response('<html>pantalla de cookies</html>');
      return new Response(LIVE);
    };
    assert.equal((await call({ fetchImpl })).body.live, true);
    mode = 'fail';
    const t1 = NOW + DIRECTO.ttlMs;
    const r = await call({ fetchImpl, now: t1 });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: false, live: false, url: CHANNEL });
    assert.equal((await call({ fetchImpl, now: t1 + 30_000 })).body.ok, false);
    assert.equal(calls.length, 2, 'dentro del minuto no vuelve a preguntar');
    mode = 'raro'; // YouTube cambia la página
    assert.deepEqual((await call({ fetchImpl, now: t1 + DIRECTO.failTtlMs })).body, { ok: false, live: false, url: CHANNEL });
    assert.equal(calls.length, 3);
    const avisos = pendingLogs().filter((l) => l.evento === 'directo_fallo');
    assert.equal(avisos.length, 1, 'un solo aviso en 30 minutos');
    assert.equal(avisos[0].nivel, 'aviso');
    mode = 'live';
    assert.equal((await call({ fetchImpl, now: t1 + 2 * DIRECTO.failTtlMs })).body.live, true, 'se recupera solo');
  });

  it('desde otra web: 403 y sin llamar a YouTube', async () => {
    const calls = [];
    const r = await call({ origin: 'https://otra.com', fetchImpl: fakeYoutube(LIVE, { calls }) });
    assert.equal(r.status, 403);
    assert.equal(calls.length, 0);
  });
});
