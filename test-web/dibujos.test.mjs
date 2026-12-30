// Herramientas de dibujo en los gráficos XZ Scalping (/socios/tradingview/) y
// XZ Señales (/socios/intradia/): lo pidió el dueño el 29-12-2026 («las
// herramientas de pintar, líneas, etc. que tiene TradingView»). Cada
// herramienta dibuja y se guarda (por página, moneda y temporalidad), elegir y
// borrar, color, deshacer, borrar todo, Escape, el gráfico no se mueve
// mientras se dibuja, lo guardado roto no rompe nada (y queda registrado), y
// cabe en móvil, 320 px y escritorio.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';

let s;
let acc;
before(async () => {
  s = await start();
  acc = await memberAccount(s.api);
});
after(async () => s?.close());

// Velas falsas: 200 de 1 min (o 1 h) que suben y bajan.
function candles(tfSec) {
  const now = Math.floor(Date.now() / 1000 / tfSec) * tfSec;
  return Array.from({ length: 200 }, (_, i) => {
    const o = 100 + Math.sin(i / 9) * 8;
    const c = 100 + Math.sin((i + 1) / 9) * 8;
    return [now - (199 - i) * tfSec, o, Math.max(o, c) + 1, Math.min(o, c) - 1, c];
  });
}
const SCALPING = (coin = 'BTC', tf = '1') => ({ ok: true, scalping: { coin, tf, velas: candles(tf === '5' ? 300 : 60), emaR: Array(200).fill(null), emaL: Array(200).fill(null), cruces: [], ops: [], modo: 'tendencia', abierta: null, stats: { hoy: { largos: 0, cortos: 0 }, total: { largos: 0, cortos: 0 } }, horas: 24, config: { apal: 20, roeTP: 10, roeSL: 10 } } });
const INTRADIA = (coin = 'BTC') => ({ ok: true, intradia: { coin, tf: '60', velas: candles(3600), senales: [], ultima: null, stats: { hoy: { largos: 0, cortos: 0 }, dias: 30, largos: 0, cortos: 0, tp1: 0, sl: 0, tp2: 0 } } });
const marketRoutes = [
  [/\/api\/mercado\/scalping/, (r) => { const u = new URL(r.request().url()); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SCALPING(u.searchParams.get('moneda'), u.searchParams.get('tf'))) }); }],
  [/\/api\/mercado\/intradia/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INTRADIA(new URL(r.request().url()).searchParams.get('moneda'))) })],
];

async function open({ path = '/socios/tradingview/', device = DESKTOP, init = null, webdriver = true, extra = [] } = {}) {
  const p = await s.newPage({ device, webdriver, token: memberToken({ acc: acc.id, uid: acc.uid }), routes: [...marketRoutes, ...extra] });
  if (init) await p.ctx.addInitScript(init);
  await p.page.goto(`${s.web}${path}`);
  await p.page.waitForSelector('[data-xz-draw] [data-draw-tool="tendencia"]');
  await p.page.waitForSelector('[data-xz-msg]', { state: 'hidden' });
  await p.page.waitForTimeout(300);
  return p;
}
const saved = (page, key = 'xz_dibujos:tradingview:BTC:1') => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key);
// Un punto del gráfico (en proporción de su ancho/alto, sin la escala de precios).
async function at(page, fx, fy) {
  const box = await page.locator('[data-xz-chart]').boundingBox();
  return { x: box.x + (box.width - 80) * fx, y: box.y + (box.height - 40) * fy };
}
async function drag(page, a, b) {
  const p1 = await at(page, ...a);
  const p2 = await at(page, ...b);
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, { steps: 4 });
  await page.mouse.move(p2.x, p2.y, { steps: 4 });
  await page.mouse.up();
}
const tool = (page, name) => page.click(`[data-draw-tool="${name}"]`);

describe('Dibujos: la barra', () => {
  it('sale encima del gráfico XZ con todas las herramientas; en la pestaña TradingView, no', async () => {
    const { page, ctx, errors } = await open();
    const tools = await page.$$eval('[data-draw-tool]', (b) => b.map((x) => [x.dataset.drawTool, x.getAttribute('aria-label')]));
    assert.deepEqual(tools.map(([k]) => k), ['cursor', 'tendencia', 'horizontal', 'vertical', 'rectangulo', 'fibo', 'medir', 'pincel', 'texto']);
    assert.ok(tools.every(([, l]) => l && l.length > 3), 'cada botón con su nombre');
    assert.equal(await page.getAttribute('[data-draw-tool="cursor"]', 'aria-pressed'), 'true');
    for (const b of ['[data-draw-undo]', '[data-draw-delete]', '[data-draw-clear]']) assert.equal(await page.isDisabled(b), true, b);
    await page.click('[data-tv-mode="tv"]');
    assert.equal(await page.isHidden('[data-xz-draw]'), true);
    await page.click('[data-tv-mode="xz"]');
    assert.equal(await page.isVisible('[data-xz-draw]'), true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Dibujos: cada herramienta', () => {
  it('tendencia arrastrando, y rectángulo con clic y clic (como TradingView)', async () => {
    const { page, ctx, errors } = await open();
    await tool(page, 'tendencia');
    assert.equal(await page.getAttribute('[data-xz-chart]', 'class'), 'xz-chart is-drawing');
    await drag(page, [0.3, 0.3], [0.6, 0.6]);
    let list = await saved(page);
    assert.equal(list.length, 1);
    assert.equal(list[0].tipo, 'tendencia');
    assert.ok(list[0].a.t < list[0].b.t && list[0].a.p > list[0].b.p, 'de arriba-izquierda a abajo-derecha');
    assert.equal(list[0].color, '#f5c542');
    assert.equal(await page.getAttribute('[data-draw-tool="cursor"]', 'aria-pressed'), 'true', 'al acabar, vuelve al cursor');
    await tool(page, 'rectangulo');
    const a = await at(page, 0.2, 0.2);
    const b = await at(page, 0.4, 0.5);
    await page.mouse.click(a.x, a.y);
    assert.equal((await saved(page)).length, 1, 'tras el primer clic, aún no');
    await page.mouse.move(b.x, b.y, { steps: 3 });
    await page.mouse.click(b.x, b.y);
    list = await saved(page);
    assert.deepEqual(list.map((d) => d.tipo), ['tendencia', 'rectangulo']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('horizontal, vertical, Fibonacci, medir, pincel y texto', async () => {
    const { page, ctx, errors } = await open();
    page.on('dialog', (d) => d.accept('Soporte <b>clave</b>'));
    await tool(page, 'horizontal');
    await page.mouse.click(...Object.values(await at(page, 0.5, 0.4)));
    await tool(page, 'vertical');
    await page.mouse.click(...Object.values(await at(page, 0.7, 0.5)));
    await tool(page, 'fibo');
    await drag(page, [0.2, 0.7], [0.5, 0.2]);
    await tool(page, 'medir');
    await drag(page, [0.55, 0.6], [0.75, 0.3]);
    await tool(page, 'pincel');
    await drag(page, [0.1, 0.1], [0.3, 0.2]);
    await tool(page, 'texto');
    await page.mouse.click(...Object.values(await at(page, 0.4, 0.8)));
    const list = await saved(page);
    assert.deepEqual(list.map((d) => d.tipo), ['horizontal', 'vertical', 'fibo', 'medir', 'pincel', 'texto']);
    assert.ok(!('b' in list[0]) && !('b' in list[1]), 'un solo punto');
    assert.ok(list[3].b.p > list[3].a.p, 'medir hacia arriba');
    assert.ok(list[4].pts.length >= 5, 'el pincel guarda el trazo');
    assert.equal(list[5].texto, 'Soporte <b>clave</b>', 'el texto tal cual (se pinta en el lienzo, no como HTML)');
    // Los dibujos de verdad salen en el lienzo: hay píxeles amarillos.
    const yellow = await page.evaluate(() => [...document.querySelectorAll('[data-xz-chart] canvas')].some((c) => {
      const g = c.getContext('2d');
      if (!g || !c.width) return false;
      const d = g.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 16) if (d[i] > 230 && d[i + 1] > 180 && d[i + 1] < 215 && d[i + 2] < 100) return true;
      return false;
    }));
    assert.ok(yellow, 'se ven en el gráfico');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('mientras se dibuja, el gráfico no se mueve; con el cursor, sí', async () => {
    const { page, ctx } = await open();
    // La escala de tiempo (fila de abajo del gráfico): si el gráfico se mueve, cambia.
    const axis = async () => (await page.mouse.move(1, 1), await page.waitForTimeout(150), page.evaluate(() => [...document.querySelectorAll('[data-xz-chart] tr:last-child canvas')].map((c) => c.toDataURL()).join()));
    await tool(page, 'rectangulo');
    // La página quieta (el clic la desliza con suavidad hasta el botón).
    await page.evaluate(() => window.scrollTo({ top: 100, behavior: 'instant' }));
    await page.waitForFunction(() => window.scrollY === 100);
    const before = await axis();
    const scroll = await page.evaluate(() => window.scrollY);
    await drag(page, [0.3, 0.4], [0.5, 0.5]);
    await page.waitForTimeout(200);
    assert.equal(await axis(), before, 'dibujando, el gráfico se queda quieto');
    assert.equal(await page.evaluate(() => window.scrollY), scroll, 'y la página también');
    // Con el cursor: arrastrar mueve el gráfico y no dibuja nada.
    await drag(page, [0.5, 0.5], [0.2, 0.5]);
    await page.waitForTimeout(200);
    assert.notEqual(await axis(), before, 'con el cursor, se mueve');
    assert.equal((await saved(page)).length, 1);
    await ctx.close();
  });
});

describe('Dibujos: elegir, color, deshacer y borrar', () => {
  it('clic encima lo elige; Supr lo borra; Deshacer lo trae; color nuevo; Borrar todo pregunta', async () => {
    const { page, ctx, errors } = await open();
    await tool(page, 'horizontal');
    await page.mouse.click(...Object.values(await at(page, 0.5, 0.5)));
    await tool(page, 'horizontal');
    await page.mouse.click(...Object.values(await at(page, 0.5, 0.25)));
    assert.equal((await saved(page)).length, 2);
    // Clic en la primera línea: queda elegida y se puede borrar.
    await page.mouse.click(...Object.values(await at(page, 0.3, 0.5)));
    assert.equal(await page.isDisabled('[data-draw-delete]'), false);
    // Color: cambia el del elegido.
    await page.click('[data-draw-color]');
    let list = await saved(page);
    assert.equal(list[0].color, '#22c98a');
    assert.equal(list[1].color, '#f5c542');
    await page.keyboard.press('Delete');
    list = await saved(page);
    assert.equal(list.length, 1);
    assert.equal(await page.isDisabled('[data-draw-delete]'), true);
    await page.click('[data-draw-undo]');
    assert.equal((await saved(page)).length, 2, 'deshacer');
    // Clic en un sitio vacío: no queda nada elegido.
    await page.mouse.click(...Object.values(await at(page, 0.5, 0.9)));
    assert.equal(await page.isDisabled('[data-draw-delete]'), true);
    // Borrar todo: si dice que no, nada; si dice que sí, todo.
    page.once('dialog', (d) => d.dismiss());
    await page.click('[data-draw-clear]');
    assert.equal((await saved(page)).length, 2);
    page.once('dialog', (d) => d.accept());
    await page.click('[data-draw-clear]');
    assert.equal(await page.evaluate(() => localStorage.getItem('xz_dibujos:tradingview:BTC:1')), null);
    assert.equal(await page.isDisabled('[data-draw-clear]'), true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('Escape deja de dibujar; volver a tocar la herramienta, también', async () => {
    const { page, ctx } = await open();
    await tool(page, 'tendencia');
    await page.keyboard.press('Escape');
    assert.equal(await page.getAttribute('[data-draw-tool="cursor"]', 'aria-pressed'), 'true');
    await tool(page, 'fibo');
    await tool(page, 'fibo');
    assert.equal(await page.getAttribute('[data-draw-tool="cursor"]', 'aria-pressed'), 'true');
    await ctx.close();
  });
});

describe('Dibujos: se guardan por gráfico', () => {
  it('por moneda y temporalidad; al volver, siguen ahí; Intradía, aparte', async () => {
    const { page, ctx } = await open();
    await tool(page, 'horizontal');
    await page.mouse.click(...Object.values(await at(page, 0.5, 0.5)));
    await page.click('[data-tv-coin="ETH"]');
    await page.waitForTimeout(500);
    assert.equal(await page.isDisabled('[data-draw-clear]'), true, 'ETH: limpio');
    await tool(page, 'vertical');
    await page.mouse.click(...Object.values(await at(page, 0.5, 0.5)));
    assert.deepEqual((await saved(page, 'xz_dibujos:tradingview:ETH:1')).map((d) => d.tipo), ['vertical']);
    await page.click('[data-tv-interval="5"]');
    await page.waitForTimeout(500);
    assert.equal(await page.isDisabled('[data-draw-clear]'), true, '5 min: limpio');
    await page.click('[data-tv-interval="1"]');
    await page.waitForTimeout(500);
    assert.equal(await page.isDisabled('[data-draw-clear]'), false, '1 min: el suyo');
    await page.reload();
    await page.waitForSelector('[data-xz-msg]', { state: 'hidden' });
    await page.click('[data-tv-coin="BTC"]');
    await page.waitForTimeout(500);
    assert.deepEqual((await saved(page)).map((d) => d.tipo), ['horizontal']);
    assert.equal(await page.isDisabled('[data-draw-clear]'), false, 'tras recargar, siguen');
    await ctx.close();
    const i = await open({ path: '/socios/intradia/' });
    assert.equal(await i.page.isDisabled('[data-draw-clear]'), true, 'Intradía tiene los suyos');
    await tool(i.page, 'horizontal');
    await i.page.mouse.click(...Object.values(await at(i.page, 0.5, 0.5)));
    assert.equal((await saved(i.page, 'xz_dibujos:intradia:BTC:60')).length, 1);
    await i.ctx.close();
  });

  it('lo guardado roto o tocado a mano no rompe nada (y lo roto queda registrado)', async () => {
    const sent = [];
    const errorRoute = [/xztraders-socios\.netlify\.app\/api\/error/, (r) => (sent.push(JSON.parse(r.request().postData() || '{}')), r.fulfill({ status: 204 }))];
    const p = await open({ webdriver: false, extra: [errorRoute], init: () => localStorage.setItem('xz_dibujos:tradingview:BTC:1', '{roto') });
    assert.equal(await p.page.isDisabled('[data-draw-clear]'), true);
    await p.page.waitForTimeout(300);
    assert.ok(sent.some((x) => x.t === 'capturado' && /^dibujos guardados:/.test(x.m)), JSON.stringify(sent));
    assert.deepEqual(p.errors, []);
    await p.ctx.close();
    const weird = JSON.stringify([
      { id: 1, tipo: 'tendencia', color: 'red;background:url(x)', a: { t: 1, p: 100 }, b: { t: 2, p: 101 } },
      { tipo: '<script>', a: { t: 1, p: 1 } },
      { tipo: 'rectangulo', a: { t: 1, p: 1 } },
      { tipo: 'texto', a: { t: 1, p: 1 }, texto: 'x'.repeat(500) },
      { tipo: 'pincel', a: { t: 1, p: 1 }, pts: [{ t: 1, p: 1 }] },
      { tipo: 'horizontal', a: { t: 'mal', p: 1 } },
    ]);
    const q = await open();
    await q.page.evaluate((w) => localStorage.setItem('xz_dibujos:tradingview:BTC:1', w), weird);
    await q.page.reload();
    await q.page.waitForSelector('[data-xz-msg]', { state: 'hidden' });
    await q.page.waitForTimeout(300);
    // Al cambiar algo se guarda ya limpio: color de la lista y texto recortado.
    await tool(q.page, 'vertical');
    await q.page.mouse.click(...Object.values(await at(q.page, 0.5, 0.5)));
    const list = await saved(q.page);
    assert.deepEqual(list.map((d) => d.tipo), ['tendencia', 'texto', 'vertical']);
    assert.equal(list[0].color, '#f5c542');
    assert.equal(list[1].texto.length, 60);
    assert.deepEqual(q.errors, []);
    await q.ctx.close();
  });
});

describe('Dibujos: en el móvil', () => {
  for (const [name, device] of [['móvil', MOBILE], ['320 px', { ...MOBILE, viewport: { width: 320, height: 640 } }], ['escritorio', DESKTOP]]) {
    it(`la barra cabe (se desliza de lado) en ${name}`, async () => {
      const { page, ctx, errors } = await open({ device });
      assert.equal(await overflow(page), false);
      const bar = await page.locator('[data-xz-draw]').boundingBox();
      const vp = page.viewportSize();
      assert.ok(bar.x >= 0 && bar.x + bar.width <= vp.width, JSON.stringify({ bar, vp }));
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('con el dedo: dibujar una tendencia', async () => {
    const { page, ctx, errors } = await open({ device: MOBILE });
    await tool(page, 'tendencia');
    const a = await at(page, 0.3, 0.3);
    const b = await at(page, 0.6, 0.6);
    // Toque: pointer events de tipo «touch».
    await page.evaluate(([a, b]) => {
      const box = document.querySelector('[data-xz-chart]');
      const ev = (type, p) => box.querySelector('canvas').dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', clientX: p.x, clientY: p.y, isPrimary: true }));
      ev('pointerdown', a);
      ev('pointermove', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      ev('pointermove', b);
      ev('pointerup', b);
    }, [a, b]);
    const list = await saved(page);
    assert.equal(list.length, 1);
    assert.equal(list[0].tipo, 'tendencia');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

// El nombre del menú (lo pidió el dueño el 30-12-2026): «Scalping 1MIN», con
// MIN en mayúsculas y junto, en el menú de abajo (móvil), en el lateral
// (escritorio), en el título de la página y en la pestaña del navegador.
describe('Scalping 1MIN: el nombre en el menú', () => {
  for (const [name, device] of [['móvil', MOBILE], ['320 px', { ...MOBILE, viewport: { width: 320, height: 640 } }], ['escritorio', DESKTOP]]) {
    it(`${name}: «Scalping 1MIN», entero (sin cortarse)`, async () => {
      const { page, ctx, errors } = await open({ device });
      const links = await page.$$eval('.tabbar__link, .side a', (as) => as.filter((a) => a.getBoundingClientRect().width > 0 && a.getAttribute('href') === '/socios/tradingview/').map((a) => {
        const sp = a.querySelector('span');
        return { text: sp.textContent, cut: sp.scrollWidth > sp.clientWidth + 1 };
      }));
      assert.equal(links.length, 1);
      assert.deepEqual(links[0], { text: 'Scalping 1MIN', cut: false });
      assert.match(await page.title(), /^Scalping 1MIN · /);
      assert.equal(await page.$eval('.nav__title strong', (n) => n.textContent).catch(() => 'Scalping 1MIN'), 'Scalping 1MIN');
      assert.equal(await page.evaluate(() => /Scalping 1m(?![/a-z])|Scalping 1min/.test(document.body.innerText)), false, 'ningún «1m» ni «1min» suelto');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
});
