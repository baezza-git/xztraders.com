// Registro guiado (/empezar/): quien vuelve a entrar por el enlace (un post de
// Telegram, la portada…) SIEMPRE pasa por el paso del exchange, aunque ya
// hubiera empezado o terminado el registro en ese móvil. Solo una recarga en la
// misma pestaña sigue donde estaba. De lo guardado, solo el UID y el email.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, start } from './ayuda.mjs';

let s;
before(async () => (s = await start()));
after(async () => s?.close());

const visible = (page) => page.$$eval('[data-su-step]', (els) => els.filter((e) => !e.hidden).map((e) => e.dataset.suStep));
const chosen = (page) => page.$$eval('[data-su-ex]', (els) => els.filter((e) => e.classList.contains('is-on') || e.getAttribute('aria-checked') === 'true').map((e) => e.dataset.suEx));
const nextShown = (page) => page.$eval('[data-su-step="1"]', (st) => [...st.querySelectorAll('[data-su-ex-need]')].some((n) => !n.hidden && n.offsetParent !== null));
// Llega al formulario (paso 2) con LBANK y deja el UID y el email escritos.
async function toForm(page) {
  await page.goto(`${s.web}/empezar/`);
  await page.click('[data-su-step="0"] [data-su-next]');
  await page.click('[data-su-ex="lbank"]');
  await page.click('[data-su-step="1"] [data-su-next]');
  await page.waitForSelector('[data-su-step="2"]:not([hidden])');
  await page.fill('#su-uid', 'LBA000VUELVE');
  await page.dispatchEvent('#su-uid', 'input');
  await page.fill('#su-email', 'vuelve@example.com');
}

describe('registro guiado: nunca se salta el exchange al volver a entrar', () => {
  for (const [name, device] of [['móvil', MOBILE], ['escritorio', DESKTOP]]) {
    it(`${name}: a medias y vuelve a entrar por el enlace → paso del exchange, sin ninguno elegido`, async () => {
      const { page, ctx, errors } = await s.newPage({ device });
      await toForm(page);
      // Guarda lo que escribió (lo hace al validar el UID y al cambiar de paso).
      await page.evaluate(() => {
        const k = 'xz_alta';
        const v = JSON.parse(localStorage.getItem(k));
        localStorage.setItem(k, JSON.stringify({ ...v, uid: 'LBA000VUELVE', email: 'vuelve@example.com' }));
      });
      // Entra otra vez por el enlace (visita nueva; GitHub Pages lleva /empezar a /empezar/).
      await page.goto(`${s.web}/empezar/`);
      await page.waitForSelector('[data-su-step="1"]:not([hidden])');
      assert.deepEqual(await visible(page), ['1']);
      assert.deepEqual(await chosen(page), [], 'ningún exchange elegido de entrada');
      assert.equal(await nextShown(page), false, 'sin elegir, no puede seguir');
      // Aunque intente avanzar (atrás/adelante del navegador), sin exchange no hay formulario.
      await page.evaluate(() => history.pushState({ su: 2 }, '', location.pathname));
      await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { su: 2 } })));
      assert.deepEqual(await visible(page), ['1']);
      // Elige el exchange y sigue: el UID y el email siguen escritos.
      await page.click('[data-su-ex="bingx"]');
      assert.deepEqual(await chosen(page), ['bingx']);
      await page.click('[data-su-step="1"] [data-su-next]');
      await page.waitForSelector('[data-su-step="2"]:not([hidden])');
      assert.equal(await page.inputValue('#su-uid'), 'LBA000VUELVE');
      assert.equal(await page.inputValue('#su-email'), 'vuelve@example.com');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('en otra pestaña (como al pulsar el enlace en Telegram) → también el paso del exchange', async () => {
    const { page, ctx, errors } = await s.newPage({ device: MOBILE });
    await toForm(page);
    const page2 = await ctx.newPage();
    await page2.goto(`${s.web}/empezar/`);
    await page2.waitForSelector('[data-su-step="1"]:not([hidden])');
    assert.deepEqual(await visible(page2), ['1']);
    assert.deepEqual(await chosen(page2), []);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('con la cuenta ya creada y vuelve a entrar → empieza por el principio (no «Revisa tu email»)', async () => {
    const { page, ctx } = await s.newPage({ device: MOBILE });
    await page.goto(`${s.web}/empezar/`);
    await page.evaluate(() => localStorage.setItem('xz_alta', JSON.stringify({ v: 2, step: 3, ex: 'lbank', uid: 'LBA000HECHO', email: 'hecho@example.com', joined: true, at: Date.now() })));
    await page.goto(`${s.web}/empezar/`);
    await page.waitForSelector('[data-su-step="0"]:not([hidden])');
    assert.deepEqual(await visible(page), ['0']);
    await page.click('[data-su-step="0"] [data-su-next]');
    await page.waitForSelector('[data-su-step="1"]:not([hidden])');
    assert.deepEqual(await chosen(page), []);
    assert.equal(await page.$eval('.su-card', (c) => c.classList.contains('is-joined')), false, '«Ya tengo mi cuenta» no sale como principal');
    await ctx.close();
  });

  it('con un enlace ?ex=bingx (botones de la portada) → el exchange del enlace, aunque antes eligiera LBANK', async () => {
    const { page, ctx } = await s.newPage({ device: MOBILE });
    await toForm(page);
    await page.goto(`${s.web}/empezar/?ex=bingx`);
    await page.waitForSelector('[data-su-step="1"]:not([hidden])');
    assert.deepEqual(await visible(page), ['1']);
    assert.deepEqual(await chosen(page), ['bingx']);
    await ctx.close();
  });

  it('una recarga en la misma pestaña sigue donde estaba (no pierde lo hecho)', async () => {
    const { page, ctx } = await s.newPage({ device: MOBILE });
    await toForm(page);
    await page.reload();
    await page.waitForSelector('[data-su-step="2"]:not([hidden])');
    assert.deepEqual(await visible(page), ['2']);
    assert.match(await page.textContent('[data-su-uidlabel]'), /LBANK/);
    await ctx.close();
  });

  it('lo guardado viejo o roto no rompe nada: empieza por el principio', async () => {
    for (const raw of ['{"step":3,"ex":"lbank","at":' + Date.now() + '}', '{"step":2,"ex":"bingx","uid":{"x":1},"at":' + Date.now() + '}', 'no es json', '{"v":2,"step":2,"ex":"lbank","at":0}']) {
      const { page, ctx, errors } = await s.newPage({ device: MOBILE });
      await page.goto(`${s.web}/empezar/`);
      await page.evaluate((v) => localStorage.setItem('xz_alta', v), raw);
      await page.goto(`${s.web}/empezar/`);
      await page.waitForSelector('[data-su-step]:not([hidden])');
      const v = await visible(page);
      assert.ok(v[0] === '0' || v[0] === '1', `${raw} → paso ${v}`);
      assert.deepEqual(await chosen(page), [], raw);
      assert.deepEqual(errors, [], raw);
      await ctx.close();
    }
  });
});
