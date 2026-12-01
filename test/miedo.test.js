import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { BTC_DIARIO } from '../src/data/btc-diario.js';
import { DAY } from '../src/ciclo.js';
import { FNG_URL, analyzeFng, parseFng, zonaDe } from '../src/miedo.js';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

// Respuesta real de alternative.me (1 dic 2026): los 400 días más nuevos y los 400 más antiguos.
const FNG = JSON.parse(readFileSync(new URL('./fixtures/fng.json', import.meta.url), 'utf8'));
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);

describe('índice de miedo y codicia', () => {
  it('zonas con los cortes de alternative.me', () => {
    assert.deepEqual([0, 25, 26, 46, 47, 54, 55, 75, 76, 100].map((v) => zonaDe(v).id), ['miedo-extremo', 'miedo-extremo', 'miedo', 'miedo', 'neutral', 'neutral', 'codicia', 'codicia', 'codicia-extrema', 'codicia-extrema']);
  });

  it('lee la respuesta de más antiguo a más nuevo y descarta valores raros', () => {
    const s = parseFng(FNG);
    assert.equal(s.length, 800);
    assert.equal(iso(s[0][0]), '2018-02-01');
    assert.equal(iso(s.at(-1)[0]), '2026-12-01');
    assert.ok(s.every((r, i) => i === 0 || r[0] > s[i - 1][0]));
    assert.deepEqual(parseFng({ data: [{ value: '120', timestamp: '86400' }, { value: '40', timestamp: '172800' }, { value: 'x', timestamp: '1' }] }), [[172800, 40]]);
    assert.throws(() => parseFng({}), /sin datos/);
  });

  it('hoy, ayer, hace una semana y un mes, y el año', () => {
    const r = analyzeFng(parseFng(FNG), BTC_DIARIO, { now: 0, nextUpdate: 3600 });
    assert.deepEqual(r.actual, { t: Date.parse('2026-12-01') / 1000, valor: 12, zona: 'miedo-extremo', nombre: 'Miedo extremo' });
    assert.equal(r.ayer.valor, 19);
    assert.equal(r.semana.t, r.actual.t - 7 * DAY);
    assert.equal(r.mes.t, r.actual.t - 30 * DAY);
    assert.ok(r.anio.min.valor <= r.actual.valor && r.anio.max.valor >= r.anio.media);
    assert.equal(Object.values(r.anio.diasZona).reduce((a, b) => a + b, 0), 365);
    assert.equal(r.proximaActualizacion, 3600);
  });

  it('qué hizo BTC 30 y 90 días después de cada zona', () => {
    const r = analyzeFng(parseFng(FNG), BTC_DIARIO, { now: 0 });
    assert.deepEqual(r.despues.map((d) => d.zona), ['miedo-extremo', 'miedo', 'neutral', 'codicia', 'codicia-extrema']);
    const all = r.despues.reduce((s, d) => s + d.dias, 0);
    assert.equal(all, 800);
    for (const d of r.despues.filter((x) => x.d30)) {
      assert.ok(d.d30.positivos >= 0 && d.d30.positivos <= 100);
      assert.ok(d.d30.n <= d.dias);
    }
    // Ejemplo a mano: un día con BTC a 100 y 30 días después a 130 → +30 %.
    const t = 10 * DAY;
    const btc = [[t, 100, 100, 100], [t + 30 * DAY, 130, 130, 130]];
    const one = analyzeFng([[t, 10]], btc, { now: 0 });
    assert.deepEqual(one.despues[0].d30, { media: 30, positivos: 100, n: 1 });
    assert.equal(one.despues[0].d90, null);
  });
});

describe('/api/mercado/miedo', () => {
  beforeEach(() => resetState());
  const ENV = { SESSION_SECRET: 'x'.repeat(40) };
  const NOW = Date.parse('2026-12-01T12:00:00Z');
  const call = (token, fetchImpl) =>
    handleApi(new Request('https://xztraders-socios.netlify.app/api/mercado/miedo', { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now: NOW, fetchImpl }).then((r) => r.json());
  const token = (deposit) => createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);
  const live = async (url) => (url === FNG_URL ? Response.json(FNG) : new Response('no', { status: 502 }));

  it('pide sesión y el depósito mínimo', async () => {
    assert.deepEqual(await call(null, live), { ok: false, code: 'no_session' });
    assert.deepEqual(await call(token({ ok: false, amount: 0 }), live), { ok: false, code: 'no_deposit' });
  });

  it('da el índice (aunque Bitstamp falle, con el precio guardado)', async () => {
    const body = await call(token({ ok: true }), live);
    assert.equal(body.ok, true);
    assert.equal(body.miedo.actual.valor, 12);
    assert.equal(body.miedo.serie.length, 800);
    assert.ok(body.miedo.btc.length > 3000);
  });

  it('sin alternative.me y sin nada guardado: unavailable', async () => {
    assert.deepEqual(await call(token({ ok: true }), async () => new Response('caído', { status: 502 })), { ok: false, code: 'unavailable' });
  });
});
