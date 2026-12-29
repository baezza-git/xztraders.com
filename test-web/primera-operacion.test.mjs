// Guía de la primera operación de futuros (lo pidió el dueño el 29-12-2026):
// con el depósito hecho y sin operar, el paso 3 enseña «Guía rápida: tu
// primera operación en 5 pasos», destacada como la del depósito, en el Inicio
// y encima de la lista de Indicadores. Con el aviso de riesgo y «No es una
// recomendación de inversión». Si ya ha operado, no sale.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberToken, overflow, start } from './ayuda.mjs';

const M320 = { ...MOBILE, viewport: { width: 320, height: 640 } };
let s;
before(async () => (s = await start()));
after(async () => s?.close());

const guide = (page) =>
  page.evaluate(() => {
    const box = document.querySelector('.onb--s3 [data-onb-easy]');
    if (!box) return null;
    const card = box.closest('.onb');
    return {
      tag: box.querySelector('.onb__easy-tag').textContent,
      title: box.querySelector('.onb__easy-title').textContent,
      steps: [...box.querySelectorAll('li')].map((li) => li.textContent),
      note: box.querySelector('.onb__easy-note').textContent,
      risk: card.querySelector('.onb__risk')?.textContent,
      oldList: card.querySelectorAll('.onb__how:not(.onb__easy-how)').length,
      lock: card.querySelector('.onb__lock')?.textContent ?? null,
    };
  });

// Primero, pasar los USDT de Spot a Futuros (sin eso no se puede operar).
const LBANK_STEPS = [
  'En LBANK, ve a «Activos» y pulsa «Transferir».',
  'De «Spot» a «Futuros»: pon tus USDT y confirma.',
  'Entra en «Futuros» y elige BTC/USDT.',
  'Apalancamiento bajo (1x o 2x) e importe pequeño.',
  'Pulsa Long (sube) o Short (baja). Luego, «Cerrar».',
];

describe('Primera operación de futuros: guía rápida', () => {
  it('Inicio: «Guía rápida», 5 pasos (primero, Spot → Futuros), riesgo y «No es una recomendación de inversión»', async () => {
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, token: memberToken({ lifetime: 0 }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('.onb--s3 [data-onb-easy]');
    const g = await guide(page);
    assert.equal(g.tag, 'Guía rápida');
    assert.equal(g.title, 'Tu primera operación en 5 pasos');
    assert.deepEqual(g.steps, LBANK_STEPS);
    assert.ok(g.steps.findIndex((t) => /Spot.*Futuros/.test(t)) < g.steps.findIndex((t) => /Long/.test(t)), 'primero pasar los USDT a Futuros, luego operar');
    assert.ok(g.steps.every((t) => t.length <= 60), 'poco texto');
    assert.equal(g.note, 'Vale cualquier operación, aunque sea pequeña.');
    assert.equal(g.risk, 'Opera solo con lo que puedas permitirte perder. No es una recomendación de inversión.');
    assert.equal(g.oldList, 0, 'sin la lista vieja repetida');
    assert.equal(await overflow(page), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('Indicadores: la guía encima de la lista, «Te queda 1 paso para desbloquear tus indicadores»', async () => {
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token: memberToken({ lifetime: 0 }) });
    await page.goto(`${s.web}/socios/indicadores/`);
    await page.waitForSelector('[data-in-list] > *');
    await page.waitForSelector('.onb--s3 [data-onb-easy]');
    const g = await guide(page);
    assert.equal(g.lock, 'Te queda 1 paso para desbloquear tus indicadores');
    assert.deepEqual(g.steps, LBANK_STEPS);
    assert.equal(await page.locator('[data-lockbox]').count(), 1);
    assert.match(await page.locator('.side').textContent(), /Pasa tus USDT a Futuros y opera: 5 pasos\./);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('BingX: los pasos dicen BingX', async () => {
    const { page, ctx } = await s.newPage({ device: MOBILE, token: memberToken({ lifetime: 0, exchange: 'bingx', uid: '1234567' }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('.onb--s3 [data-onb-easy]');
    assert.equal((await guide(page)).steps[0], 'En BingX, ve a «Activos» y pulsa «Transferir».');
    await ctx.close();
  });
  it('ya ha operado: no sale (ni en Inicio ni en Indicadores); sin depósito, sale la del depósito', async () => {
    for (const path of ['/socios/', '/socios/indicadores/']) {
      const { page, ctx } = await s.newPage({ device: MOBILE, token: memberToken({ lifetime: 25_000 }) });
      await page.goto(`${s.web}${path}`);
      await page.waitForSelector(path === '/socios/' ? '[data-tier-lead]' : '[data-in-list] > *');
      await page.waitForTimeout(700);
      assert.equal(await guide(page), null, path);
      await ctx.close();
    }
    const { page, ctx } = await s.newPage({ device: MOBILE, token: memberToken({ deposited: false, lifetime: 0 }) });
    await page.goto(`${s.web}/socios/indicadores/`);
    await page.waitForSelector('[data-onb-easy]');
    assert.equal(await guide(page), null);
    assert.equal(await page.textContent('[data-onb-easy] .onb__easy-tag'), 'La forma más fácil');
    await ctx.close();
  });
  it('cabe en 320 px', async () => {
    const { page, ctx } = await s.newPage({ device: M320, token: memberToken({ lifetime: 0 }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('.onb--s3 [data-onb-easy]');
    assert.ok(await page.$eval('.onb--s3 [data-onb-easy]', (e) => e.getBoundingClientRect().right <= innerWidth + 0.5));
    assert.equal(await overflow(page), false);
    await ctx.close();
  });
});
