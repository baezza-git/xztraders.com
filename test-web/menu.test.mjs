// Menú del área de socios (lo pidió el dueño el 30-12-2026): el grupo
// «Mercado» se llama «Herramientas» y en el menú lateral (escritorio) es
// plegable: cerrado de entrada, abierto en sus páginas, se recuerda lo que
// elige el socio y funciona con el teclado. En el móvil, el botón de abajo y su
// panel también dicen «Herramientas», y los nombres de la barra no se pisan.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';

let s;
let tk;
before(async () => {
  s = await start();
  const acc = await memberAccount(s.api);
  tk = memberToken({ acc: acc.id, uid: acc.uid });
});
after(async () => s?.close());

const TOOLS = ['/socios/volumen/', '/socios/fibonacci/', '/socios/liquidaciones/', '/socios/noticias/', '/socios/calendario/', '/socios/ciclo/'];
async function open(path = '/socios/ranking/', device = DESKTOP, init = null) {
  const p = await s.newPage({ device, token: tk });
  if (init) await p.ctx.addInitScript(init);
  await p.page.goto(`${s.web}${path}`);
  await p.page.waitForSelector(device === DESKTOP ? '.side' : '.tabbar.mbar');
  return p;
}
const fold = (page) => page.$eval('[data-side-fold]', (b) => {
  const box = document.getElementById(b.getAttribute('aria-controls'));
  return { text: b.textContent.trim(), expanded: b.getAttribute('aria-expanded'), hidden: box.hidden, links: [...box.querySelectorAll('a')].map((a) => a.getAttribute('href')), visible: [...box.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height > 0).length };
});

describe('Menú lateral: «Herramientas», plegable', () => {
  it('se llama «Herramientas» (ya no «Mercado»), cerrado de entrada, con sus 6 páginas dentro', async () => {
    const { page, ctx, errors } = await open();
    const f = await fold(page);
    assert.deepEqual(f, { text: 'Herramientas', expanded: 'false', hidden: true, links: TOOLS, visible: 0 });
    assert.equal(await page.$$eval('.side__group', (g) => g.some((n) => n.textContent.trim() === 'Mercado')), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('al pulsar se abre y se cierra; se recuerda al cambiar de página', async () => {
    const { page, ctx, errors } = await open();
    await page.click('[data-side-fold]');
    let f = await fold(page);
    assert.deepEqual([f.expanded, f.hidden, f.visible], ['true', false, 6]);
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('[data-side-fold]');
    f = await fold(page);
    assert.equal(f.expanded, 'true', 'sigue abierto en otra página');
    await page.click('[data-side-fold]');
    f = await fold(page);
    assert.deepEqual([f.expanded, f.hidden, f.visible], ['false', true, 0]);
    await page.reload();
    await page.waitForSelector('[data-side-fold]');
    assert.equal((await fold(page)).expanded, 'false', 'y cerrado también se recuerda');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('en una de sus páginas sale abierto (con la página marcada), aunque se cerrara antes', async () => {
    const { page, ctx } = await open('/socios/fibonacci/', DESKTOP, () => localStorage.setItem('xz_menu_herramientas', '0'));
    const f = await fold(page);
    assert.deepEqual([f.expanded, f.hidden], ['true', false]);
    assert.equal(await page.$eval('#side-fold-herramientas a[aria-current="page"]', (a) => a.getAttribute('href')), '/socios/fibonacci/');
    await ctx.close();
  });

  it('con el teclado: Tab hasta el título y Enter lo abre', async () => {
    const { page, ctx } = await open();
    await page.focus('[data-side-fold]');
    await page.keyboard.press('Enter');
    assert.equal((await fold(page)).expanded, 'true');
    await page.keyboard.press('Space');
    assert.equal((await fold(page)).expanded, 'false');
    await ctx.close();
  });

  it('almacenamiento del navegador lleno: se abre y se cierra igual, sin fallos (no se recuerda)', async () => {
    const { page, ctx, errors } = await open('/socios/ranking/', DESKTOP, () => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'xz_menu_herramientas') throw new DOMException('lleno', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    });
    await page.click('[data-side-fold]');
    assert.equal((await fold(page)).expanded, 'true');
    await page.click('[data-side-fold]');
    assert.equal((await fold(page)).expanded, 'false');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Móvil: «Herramientas» abajo', () => {
  for (const width of [320, 360, 390, 430]) {
    it(`${width} px: el botón y su panel dicen «Herramientas»; los nombres de la barra no se pisan`, async () => {
      const { page, ctx, errors } = await open('/socios/ranking/', { ...MOBILE, viewport: { width, height: 700 } });
      const labels = await page.$$eval('.tabbar.mbar > .tabbar__link', (as) => as.map((a) => {
        const sp = [...a.querySelectorAll('span')].find((x) => !x.className);
        const ar = a.getBoundingClientRect();
        const sr = sp.getBoundingClientRect();
        return { text: sp.textContent, inside: sr.left >= ar.left - 0.5 && sr.right <= ar.right + 0.5 };
      }));
      assert.deepEqual(labels.map((l) => l.text), ['Inicio', 'Scalping 1MIN', 'Herramientas', 'Intradía 1H', 'Más']);
      assert.ok(labels.every((l) => l.inside), JSON.stringify(labels));
      assert.equal(await overflow(page), false);
      await page.click('[data-menu-open="mercado"]');
      await page.waitForSelector('[data-sheet="mercado"]:not([hidden])', { state: 'visible' }).catch(() => {});
      assert.equal(await page.$eval('[data-sheet="mercado"] .mmenu__who strong', (n) => n.textContent), 'Herramientas');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
});

describe('Menú: «Grupo Privado» (antes «Grupo Señales»)', () => {
  it('escritorio: el enlace del menú lateral dice «Grupo Privado»', async () => {
    const { page, ctx, errors } = await open();
    assert.equal(await page.$eval('.side a[href="/socios/notificaciones/"]', (a) => a.textContent.trim()), 'Grupo Privado');
    assert.equal(await page.$$eval('.side a', (l) => l.some((a) => /Grupo Señales/.test(a.textContent))), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('móvil: la casilla de «Más» dice «Grupo Privado»', async () => {
    const { page, ctx, errors } = await open('/socios/ranking/', MOBILE);
    await page.click('[data-menu-open="mas"]');
    assert.equal(await page.$eval('[data-sheet="mas"] a[href="/socios/notificaciones/"]', (a) => a.textContent.trim()), 'Grupo Privado');
    assert.equal(await page.$$eval('[data-sheet="mas"] a', (l) => l.some((a) => /Grupo Señales/.test(a.textContent))), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('en su página, el título de arriba también dice «Grupo Privado»', async () => {
    const { page, ctx, errors } = await open('/socios/notificaciones/');
    assert.match(await page.textContent('body'), /Grupo Privado/);
    assert.doesNotMatch(await page.textContent('body'), /Grupo Señales/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
