import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { NEWS_URL, TRANSLATE_URL, parseNews } from '../src/noticias.js';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

// Respuesta real del feed «Crypto» de Watcher Guru (23 dic 2026, /client-api/news/stories), recortada.
const FEED = JSON.parse(readFileSync(new URL('./fixtures/watcherguru-cripto.json', import.meta.url), 'utf8'));

describe('noticias de Watcher Guru', () => {
  it('saca titular, hora, fuente, enlace y mercados, de más nueva a más antigua', () => {
    const items = parseNews(FEED);
    assert.equal(items.length, FEED.items.length);
    for (const n of items) {
      assert.equal(typeof n.headline, 'string');
      assert.ok(n.headline.length > 5);
      assert.ok(Number.isFinite(n.time));
      assert.ok(n.url === null || n.url.startsWith('https://'));
      assert.ok(n.source.length > 0);
      for (const m of n.markets) assert.deepEqual(Object.keys(m), ['market', 'direction', 'impact']);
    }
    assert.ok(items.every((n, i) => i === 0 || items[i - 1].time >= n.time));
    assert.ok(items.some((n) => n.markets.some((m) => m.market === 'crypto')));
  });

  it('descarta enlaces que no son https y datos raros', () => {
    const [n] = parseNews({
      items: [
        { id: 1, leadId: 1, time: '2026-11-27T10:00:00Z', headline: '  Bitcoin   sube ', alerts: [{ id: 1, sourceId: 9, url: 'javascript:alert(1)' }], markets: [{ market: 'crypto', direction: 'bullish', impact: 'high' }, { market: '<b>', direction: 'x', impact: 'y' }], tickers: [{ symbol: 'BTC', direction: 'bullish' }, { symbol: '<script>', direction: 'bullish' }] },
        { id: 2, time: 'no es fecha', headline: 'Sin hora' },
      ],
      sources: { 9: { code: 'reuters', name: 'Reuters' } },
    });
    assert.deepEqual(n, { id: '1', time: Date.parse('2026-11-27T10:00:00Z'), headline: 'Bitcoin sube', url: null, source: 'Reuters', more: 0, markets: [{ market: 'crypto', direction: 'bullish', impact: 'high' }], tickers: [{ symbol: 'BTC', direction: 'bullish' }] });
    assert.throws(() => parseNews({}), /sin noticias/);
  });

  it('entiende el formato nuevo: «reports» con la fuente dentro', () => {
    const [n] = parseNews({
      items: [{ id: 'a1', leadId: 'a1', time: '2026-12-23T10:00:00Z', headline: 'BTC sube', reportCount: 3, reports: [{ id: 'a1', source: { code: 'reuters', name: 'Reuters' }, url: 'https://reuters.com/x' }], markets: [], tickers: [] }],
    });
    assert.equal(n.source, 'Reuters');
    assert.equal(n.url, 'https://reuters.com/x');
    assert.equal(n.more, 2);
    const [x] = parseNews({ items: [{ id: 'b', time: '2026-12-23T10:00:00Z', headline: 'Desde X', reports: [{ id: 'b', source: { code: 'aljazeera', name: 'Al Jazeera' }, statement: { source: 'x', author: '@AJEnglish' }, url: 'https://x.com/AJEnglish/status/1' }] }] });
    assert.equal(x.source, '@AJEnglish');
  });
});

describe('/api/mercado/noticias', () => {
  beforeEach(() => resetState());
  const ENV = { SESSION_SECRET: 'x'.repeat(40) };
  const NOW = Date.parse('2026-11-28T00:00:00Z');
  let calls;
  let fail;
  let translated;
  let translateFail;
  // Traductor falso: «ES: » delante de cada línea, con la respuesta partida en trozos como la de Google.
  const translator = (init) => {
    const lines = new URLSearchParams(init.body).get('q').split('\n');
    translated.push(...lines);
    if (translateFail) return new Response('no', { status: 429 });
    return Response.json([lines.map((l, i) => [`ES: ${l}${i < lines.length - 1 ? '\n' : ''}`, l])]);
  };
  const wg = async (url, init) => {
    if (url === TRANSLATE_URL) return translator(init);
    const u = new URL(url);
    assert.equal(`${u.origin}${u.pathname}`, NEWS_URL);
    assert.equal(init.method, undefined); // GET
    calls.push(u.searchParams.get('feed'));
    if (fail) return new Response('no', { status: 502 });
    return Response.json(FEED);
  };
  const call = (token, query = '?feed=cripto', now = NOW) =>
    handleApi(new Request(`https://xztraders-socios.netlify.app/api/mercado/noticias${query}`, { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now, fetchImpl: wg }).then((r) => r.json());
  const token = (deposit) => createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);
  beforeEach(() => {
    calls = [];
    fail = false;
    translated = [];
    translateFail = false;
  });

  it('pide sesión, el depósito mínimo y un feed conocido', async () => {
    assert.deepEqual(await call(null), { ok: false, code: 'no_session' });
    assert.deepEqual(await call(token({ ok: false, amount: 0 })), { ok: false, code: 'no_deposit' });
    assert.equal((await call(token({ ok: true }), '?feed=__proto__')).code, 'bad_request');
    assert.equal(calls.length, 0);
  });

  it('da las noticias y las guarda un minuto para todos los socios', async () => {
    const body = await call(token({ ok: true, amount: 500 }));
    assert.equal(body.ok, true);
    assert.equal(body.noticias.feed, 'cripto');
    assert.equal(body.noticias.items.length, FEED.items.length);
    assert.equal(calls[0], 'crypto');
    // Titulares en español, con el original en «en».
    const [first] = body.noticias.items;
    assert.equal(first.headline, `ES: ${first.en}`);
    assert.equal(translated.length, new Set(FEED.items.map((i) => i.headline.trim())).size);
    await call(token({ ok: true }), '?feed=cripto', NOW + 30_000);
    assert.equal(calls.length, 1);
    await call(token({ ok: true }), '?feed=finanzas', NOW + 30_000);
    assert.equal(calls.length, 2);
    // Si Watcher Guru falla, siguen las de antes.
    fail = true;
    const old = await call(token({ ok: true }), '?feed=cripto', NOW + 120_000);
    assert.equal(old.ok, true);
    assert.equal(old.noticias.items.length, FEED.items.length);
  });

  it('cada titular se traduce una vez; si el traductor falla, sale en inglés', async () => {
    translateFail = true;
    const en = await call(token({ ok: true }));
    assert.equal(en.ok, true);
    assert.ok(en.noticias.items.every((n) => !n.en && !n.headline.startsWith('ES: ')));
    translateFail = false;
    translated = [];
    const es = await call(token({ ok: true }), '?feed=cripto', NOW + 61_000);
    assert.ok(es.noticias.items.every((n) => n.headline === `ES: ${n.en}`));
    const n = translated.length;
    assert.ok(n > 0);
    await call(token({ ok: true }), '?feed=cripto', NOW + 200_000);
    assert.equal(translated.length, n);
  });

  it('sin noticias guardadas y con Watcher Guru caído, dice unavailable', async () => {
    fail = true;
    assert.deepEqual(await call(token({ ok: true })), { ok: false, code: 'unavailable' });
  });
});
