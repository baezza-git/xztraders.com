// Gráficos con velas: al cambiar de moneda, la escala de precios vuelve a
// ajustarse sola (lo avisó el dueño el 31-12-2026). Antes, si el socio movía o
// estiraba la columna de precios en BTC (≈90.000) y pasaba a SOL (≈125), el
// gráfico se quedaba con los precios de BTC y las velas de SOL salían fuera:
// se veía vacío hasta recargar la página.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, memberAccount, memberToken, start } from './ayuda.mjs';

let s;
let tk;
before(async () => {
  s = await start();
  const acc = await memberAccount(s.api);
  tk = memberToken({ acc: acc.id, uid: acc.uid });
});
after(async () => s?.close());

// Página, botón de moneda, caja del gráfico y aviso de «Cargando…».
const PAGES = [
  ['Intradía 1H', '/socios/intradia/', 'tv', '[data-xz-chart]', '[data-xz-msg]'],
  ['Scalping 1MIN', '/socios/tradingview/', 'tv', '[data-xz-chart]', '[data-xz-msg]'],
  ['Volume Profile', '/socios/volumen/', 'vp', '[data-vp-chart]', '[data-vp-msg]'],
  ['Fibonacci', '/socios/fibonacci/', 'fib', '[data-fib-chart]', '[data-fib-msg]'],
  ['EMA 200', '/socios/ema/', 'ema', '[data-ema-chart]', '[data-ema-msg]'],
];

// Píxeles de color vivo (velas, señales, cajas) dentro del gráfico: si las
// velas salen fuera de la escala, casi no queda ninguno.
const colored = (page, chart) => page.$$eval(`${chart} canvas`, (list) => list.reduce((n, c) => {
  const ctx = c.getContext('2d');
  if (!ctx || !c.width || !c.height) return n;
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 110 && d[i + 3] > 200) n++;
  return n;
}, 0));
const loaded = (page, msg) => page.waitForFunction((m) => document.querySelector(m)?.hidden, msg, { timeout: 20_000 });

// Estira la escala arrastrando la columna de precios (derecha) hacia abajo.
async function stretch(page, chart, dy = 160) {
  const b = await page.$eval(chart, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const x = b.x + b.w - 25;
  const y = b.y + b.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(b.x + 5, b.y + 5);
}

describe('Escala de precios al cambiar de moneda', () => {
  for (const [name, path, key, chart, msg] of PAGES) {
    it(`${name}: tras estirar la escala en BTC, SOL se ve con sus velas`, async () => {
      const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token: tk });
      await page.goto(`${s.web}${path}`);
      await page.click(`[data-${key}-coin="BTC"]`);
      await loaded(page, msg);
      await page.waitForTimeout(600);
      const btc = await colored(page, chart);
      assert.ok(btc > 500, `${name}: BTC se ve (${btc})`);
      await stretch(page, chart);
      await page.waitForTimeout(300);
      await page.click(`[data-${key}-coin="SOL"]`);
      await loaded(page, msg);
      await page.waitForTimeout(800);
      const sol = await colored(page, chart);
      assert.ok(sol > btc * 0.3, `${name}: SOL se ve con sus velas (BTC ${btc}, SOL ${sol})`);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('volver a BTC también se ajusta (ida y vuelta)', async () => {
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token: tk });
    await page.goto(`${s.web}/socios/intradia/`);
    await loaded(page, '[data-xz-msg]');
    await page.waitForTimeout(600);
    const btc = await colored(page, '[data-xz-chart]');
    await page.click('[data-tv-coin="SOL"]');
    await loaded(page, '[data-xz-msg]');
    await stretch(page, '[data-xz-chart]');
    await page.click('[data-tv-coin="BTC"]');
    await loaded(page, '[data-xz-msg]');
    await page.waitForTimeout(800);
    const back = await colored(page, '[data-xz-chart]');
    assert.ok(back > btc * 0.3, `BTC otra vez (${btc} → ${back})`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
