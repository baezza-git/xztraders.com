// Depósito pendiente (lo pidió el dueño el 28-12-2026): a muchos socios les
// cuesta depositar; lo más fácil es enviar USDT o USDC desde otro exchange.
// En el aviso del paso 2 (Inicio y páginas bloqueadas) va destacado «La forma
// más fácil» con los pasos; también en la tarjeta del siguiente paso del
// menú. Con el depósito hecho, no sale. Cabe en móvil, 320 px y escritorio.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberToken, overflow, start } from './ayuda.mjs';

const M320 = { ...MOBILE, viewport: { width: 320, height: 640 } };
let s;
before(async () => (s = await start()));
after(async () => s?.close());

const easy = (page) =>
  page.evaluate(() => {
    const box = document.querySelector('[data-onb-easy]');
    if (!box) return null;
    return {
      tag: box.querySelector('.onb__easy-tag').textContent,
      title: box.querySelector('.onb__easy-title').textContent,
      steps: [...box.querySelectorAll('li')].map((li) => li.textContent),
      note: box.querySelector('.onb__easy-note').textContent,
      visible: box.getBoundingClientRect().height > 0,
      inDepositCard: Boolean(box.closest('.onb--s2')),
    };
  });

describe('Depósito pendiente: «La forma más fácil»', () => {
  it('Inicio: destacado en el paso 2, con los pasos para enviarlo desde otro exchange', async () => {
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, token: memberToken({ deposited: false }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('[data-onb-easy]');
    const r = await easy(page);
    assert.equal(r.tag, 'La forma más fácil');
    assert.equal(r.title, 'Envía USDT o USDC desde otro exchange');
    assert.deepEqual(r.steps, [
      'En LBANK, pulsa «Depositar», elige USDT o USDC y copia tu dirección.',
      'En tu otro exchange, pulsa «Retirar» y pega esa dirección.',
      'Elige la misma red en los dos. Si no coincide, el dinero se puede perder.',
      'Envía 100 o un poco más: el envío tiene comisión y tienen que llegar 100.',
    ]);
    assert.equal(r.note, 'Llega en unos minutos y todo se desbloquea solo.');
    assert.ok(r.visible && r.inDepositCard);
    assert.match(await page.textContent('.onb--s2 .onb__why'), /No es un pago/);
    assert.equal(await page.locator('.onb--s2 .onb__how:not(.onb__easy-how)').count(), 0, 'sin la lista vieja repetida');
    assert.equal(await overflow(page), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('en una página bloqueada (Academia) y en la tarjeta del siguiente paso del menú', async () => {
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token: memberToken({ deposited: false }) });
    await page.goto(`${s.web}/socios/academia/`);
    await page.waitForSelector('[data-onb-easy]');
    assert.equal((await easy(page)).title, 'Envía USDT o USDC desde otro exchange');
    assert.match(await page.locator('.side').textContent(), /Lo más fácil: envía USDT o USDC desde otro exchange\./);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('socio de BingX sin depósito: los pasos dicen BingX', async () => {
    const { page, ctx } = await s.newPage({ device: MOBILE, token: memberToken({ deposited: false, exchange: 'bingx', uid: '1234567' }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('[data-onb-easy]');
    assert.equal((await easy(page)).steps[0], 'En BingX, pulsa «Depositar», elige USDT o USDC y copia tu dirección.');
    await ctx.close();
  });
  it('con el depósito hecho (o aún sin cuenta verificada), no sale', async () => {
    for (const token of [memberToken({ deposited: true }), memberToken({ deposited: false, extra: { pending: 'not_registered' } })]) {
      const { page, ctx } = await s.newPage({ device: MOBILE, token });
      await page.goto(`${s.web}/socios/`);
      await page.waitForSelector('[data-tier-lead]');
      await page.waitForTimeout(800);
      assert.equal(await easy(page), null);
      await ctx.close();
    }
  });
  for (const [name, device] of [['320 px', M320], ['escritorio', DESKTOP]]) {
    it(`cabe en ${name}`, async () => {
      const { page, ctx } = await s.newPage({ device, token: memberToken({ deposited: false }) });
      await page.goto(`${s.web}/socios/`);
      await page.waitForSelector('[data-onb-easy]');
      const fits = await page.$eval('[data-onb-easy]', (e) => {
        const b = e.getBoundingClientRect();
        return b.left >= 0 && b.right <= innerWidth + 0.5;
      });
      assert.ok(fits);
      assert.equal(await overflow(page), false);
      await ctx.close();
    });
  }
});
