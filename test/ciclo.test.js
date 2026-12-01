import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BTC_DIARIO } from '../src/data/btc-diario.js';
import { DAY, NEXT_HALVING_BLOCK, analyzeCycles, estimateNextHalving, fallbackNextHalving, mergeDaily } from '../src/ciclo.js';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 1000;
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const upTo = (date) => BTC_DIARIO.filter((r) => r[0] <= day(date));
const NEXT = { t: day('2028-04-12'), bloque: NEXT_HALVING_BLOCK, estimado: true };
const at = (date) => analyzeCycles(upTo(date), { now: day(date), nextHalving: NEXT });

describe('ciclo de Bitcoin', () => {
  it('el histórico de Bitstamp va día a día, sin huecos, desde 2011', () => {
    assert.equal(iso(BTC_DIARIO[0][0]), '2011-08-22');
    for (let i = 1; i < BTC_DIARIO.length; i++) assert.equal(BTC_DIARIO[i][0] - BTC_DIARIO[i - 1][0], DAY);
    assert.ok(BTC_DIARIO.every((r) => r[1] >= r[2] && r[3] > 0));
  });

  it('encuentra los techos y suelos de los ciclos pasados', () => {
    const r = at('2026-11-30');
    const ciclos = r.ciclos.map((c) => [iso(c.halving.t), iso(c.techo.t), c.techo.precio, c.suelo && iso(c.suelo.t), c.suelo?.precio]);
    assert.deepEqual(ciclos, [
      ['2012-11-28', '2013-11-30', 1163, '2015-01-14', 152.4],
      ['2016-07-09', '2017-12-17', 19666, '2018-12-15', 3122],
      ['2020-05-11', '2021-11-10', 69000, '2022-11-21', 15479],
      ['2024-04-20', '2025-10-06', 126272, '2026-11-21', 55081],
    ]);
    assert.deepEqual(r.ciclos.map((c) => c.dias.bajista), [410, 363, 376, 411]);
    assert.deepEqual(r.ciclos.map((c) => c.caida), [-86.9, -84.1, -77.6, -56.4]);
    // El último suelo aún no está confirmado: no cuenta para las medias.
    assert.deepEqual(r.medias.bajista, { min: 363, max: 410, media: 383, n: 3 });
    assert.equal(r.caidas.tendencia, -73.6);
  });

  it('nov. 2026: bajista, con la ventana de suelo y el próximo techo proyectados', () => {
    const r = at('2026-11-30');
    assert.equal(r.actual.fase, 'bajista');
    assert.equal(iso(r.actual.faseDesde), '2025-10-06');
    assert.equal(r.actual.ciclo, 4);
    assert.equal(r.ciclos[3].suelo.confirmado, false);
    assert.deepEqual([iso(r.proyeccion.suelo.ventana.desde), iso(r.proyeccion.suelo.ventana.hasta)], ['2026-10-04', '2026-11-20']);
    assert.deepEqual(r.proyeccion.suelo.escenarios.map((e) => e.id), ['tendencia', 'media']);
    assert.ok(r.actual.indicadorSuelo.valor > 50 && r.actual.indicadorSuelo.valor <= 100);
    assert.equal(r.actual.indicadorTecho.valor, 0);
    // Próximo techo: tras el próximo halving, con lo que duraron los alcistas.
    assert.equal(r.proyeccion.techo.desde, NEXT.t + r.medias.alcista.min * DAY);
    assert.equal(r.proyeccion.techo.hasta, NEXT.t + r.medias.alcista.max * DAY);
    assert.deepEqual(r.proyeccion.segmentos.map((s) => s.tipo), ['suelo', 'lateral', 'alcista', 'techo']);
    assert.equal(r.fases.at(-1).tipo, 'bajista');
    assert.equal(r.fases.at(-1).enCurso, true);
  });

  it('jun. 2025: alcista, sin techo confirmado aún', () => {
    const r = at('2025-06-01');
    assert.equal(r.actual.fase, 'alcista');
    assert.equal(r.ciclos[3].techo.confirmado, false);
    assert.equal(r.ciclos[3].suelo, null);
    assert.ok(r.actual.indicadorTecho.valor > 0);
    assert.equal(r.proyeccion.segmentos.at(-1).tipo, 'techo');
  });

  it('ene. 2024: lateral (suelo de 2022 confirmado) hasta el halving', () => {
    const r = analyzeCycles(upTo('2024-01-01'), { now: day('2024-01-01'), nextHalving: { t: day('2024-04-20'), bloque: 840_000 } });
    assert.equal(r.actual.fase, 'lateral');
    assert.equal(r.actual.indicadorSuelo.marcado, true);
    assert.equal(iso(r.actual.faseDesde), '2022-11-21');
  });

  it('próximo halving: bloques que faltan a 10 minutos', () => {
    const now = day('2026-12-01');
    const h = estimateNextHalving(978_320, now);
    assert.equal(h.bloquesQueFaltan, 71_680);
    assert.equal(iso(h.t), '2028-04-11'); // 71.680 × 10 min = 497,8 días
    assert.equal(iso(fallbackNextHalving().t), '2028-04-17');
  });

  it('une el histórico con los días nuevos y descarta los raros', () => {
    const base = [[1, 10, 5, 8], [2, 11, 6, 9]];
    assert.deepEqual(mergeDaily(base, [[2, 12, 6, 10], [3, 13, 7, 12], [4, 0, 0, 0]]), [[1, 10, 5, 8], [2, 12, 6, 10], [3, 13, 7, 12]]);
  });
});

describe('/api/mercado/ciclo', () => {
  beforeEach(() => resetState());
  const ENV = { SESSION_SECRET: 'x'.repeat(40) };
  const NOW = Date.parse('2026-12-01T12:00:00Z');
  const lastT = BTC_DIARIO.at(-1)[0];
  const call = (token, fetchImpl) =>
    handleApi(new Request('https://xztraders-socios.netlify.app/api/mercado/ciclo', { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now: NOW, fetchImpl }).then((r) => r.json());
  const token = (deposit) => createSession({ uid: 'LBA1', at: NOW, stats: { deposit } }, ENV.SESSION_SECRET, NOW);
  const live = async (url) => {
    if (url.includes('bitstamp')) {
      const t = lastT + DAY;
      return Response.json({ data: { ohlc: [{ timestamp: String(t), open: '1', high: '62000', low: '59000', close: '61500', volume: '1' }] } });
    }
    if (url.endsWith('/blocks/tip/height')) return new Response('978320');
    return new Response('no', { status: 404 });
  };

  it('pide sesión y el depósito mínimo', async () => {
    assert.deepEqual(await call(null, live), { ok: false, code: 'no_session' });
    assert.deepEqual(await call(token({ ok: false, amount: 0 }), live), { ok: false, code: 'no_deposit' });
  });

  it('da el ciclo con el precio de hoy y el próximo halving de mempool.space', async () => {
    const body = await call(token({ ok: true, amount: 200 }), live);
    assert.equal(body.ok, true);
    assert.equal(body.ciclo.precio.precio, 61500);
    assert.equal(body.ciclo.proximoHalving.bloquesQueFaltan, 71_680);
    assert.equal(body.ciclo.serie.length, BTC_DIARIO.length + 1);
    assert.equal(body.ciclo.ciclos.length, 4);
  });

  it('si Bitstamp y mempool.space fallan, sigue con el histórico guardado', async () => {
    const body = await call(token({ ok: true }), async () => new Response('caído', { status: 502 }));
    assert.equal(body.ok, true);
    assert.equal(body.ciclo.precio.t, lastT);
    assert.equal(body.ciclo.proximoHalving.bloquesQueFaltan, null);
  });
});
