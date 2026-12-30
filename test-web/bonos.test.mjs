// Bonos de LBANK (lo pidió el dueño el 30-12-2026): tres promociones nuevas
// (Navidad, Año Nuevo 2027, Earn) con los días que quedan, que se quitan solas
// al terminar, y «HOT» en el menú mientras haya alguna. Las fechas de fin las da
// LBANK en la página de cada promoción.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { SESSION_SECRET } from '../scripts/api-local.mjs';
import { createSession } from '../src/session.js';
import { DESKTOP, MOBILE, memberAccount, overflow, start } from './ayuda.mjs';

let s;
let tk;
before(async () => {
  s = await start();
  const acc = await memberAccount(s.api);
  // Sesión larga (90 días): las pruebas mueven el reloj del navegador hasta febrero.
  const now = Date.now();
  const stats = { exchange: 'lbank', since: now - 90 * 864e5, deposit: { ok: true, amount: 150 }, deposited: true, lifetime: 25000, month: 3000, previousMonth: 5000, week: 800, monthDays: [], complete: true, tierId: 'none', lastTrade: now - 2 * 864e5 };
  tk = createSession({ uid: acc.uid, at: now, stats, acc: acc.id }, SESSION_SECRET, now, 24 * 90);
});
after(async () => s?.close());

const FIN = { navidad: '2027-01-12T09:59:59Z', anyo: '2027-01-05T15:59:59Z', earn: '2027-01-30T15:59:59Z' };
const LINKS = { navidad: 'https://www.lbank.com/s/vFktKDn', 'anyo-nuevo': 'https://www.lbank.com/s/vFku4Wd', earn: 'https://www.lbank.com/s/vFkucml' };

// Abre la página con el reloj del navegador fijo en `at` (si se da).
async function open(path, { device = DESKTOP, at = null } = {}) {
  const p = await s.newPage({ device, token: tk });
  if (at) await p.page.clock.setFixedTime(new Date(at));
  await p.page.goto(`${s.web}${path}`);
  await p.page.waitForSelector(device === DESKTOP ? '.side' : '.tabbar.mbar');
  return p;
}
const cards = (page) => page.$$eval('[data-bonos] [data-bono]', (list) => list.map((c) => ({
  id: c.dataset.bono,
  title: c.querySelector('.offer__title').textContent,
  chips: [...c.querySelectorAll('.offer__chips .chip')].map((x) => x.textContent),
  href: c.querySelector('a.btn').getAttribute('href'),
  target: c.querySelector('a.btn').target,
  rel: c.querySelector('a.btn').rel,
  hot: c.classList.contains('offer--hot'),
})));
const sideBadge = (page) => page.$eval('.side a[href="/socios/beneficios/"]', (a) => [...a.querySelectorAll('.side__hot, .side__usdt')].map((b) => b.textContent));

describe('Bonos: la página', () => {
  it('salen los 3 bonos nuevos, el que acaba antes primero, con sus días y su fin', async () => {
    const { page, ctx, errors } = await open('/socios/beneficios/', { at: '2026-12-30T12:00:00Z' });
    const c = await cards(page);
    assert.deepEqual(c.map((x) => x.id), ['anyo-nuevo', 'navidad', 'earn']);
    assert.deepEqual(c.map((x) => x.chips), [
      ['Quedan 7 días', 'Hasta el 5 de enero'],
      ['Quedan 13 días', 'Hasta el 12 de enero'],
      ['Quedan 32 días', 'Hasta el 30 de enero'],
    ]);
    for (const x of c) {
      assert.equal(x.href, LINKS[x.id], `enlace de ${x.id}`);
      assert.equal(x.target, '_blank');
      assert.match(x.rel, /noopener/);
    }
    assert.deepEqual(c.map((x) => x.hot), [true, false, false], 'solo el primero destacado');
    assert.equal(await page.$$eval('[data-bonos] a[href*="vCywVhB"]', (a) => a.length), 0, 'el bono viejo ya no está');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('el último día dice «Último día»', async () => {
    const { page, ctx } = await open('/socios/beneficios/', { at: '2027-01-05T03:00:00Z' });
    const c = await cards(page);
    assert.deepEqual(c[0].chips, ['Último día', 'Hasta el 5 de enero']);
    assert.equal(await page.$eval('[data-bono="anyo-nuevo"] .chip', (x) => x.classList.contains('chip--hot')), true);
    await ctx.close();
  });

  it('se quitan solos al terminar (justo al pasar la hora de LBANK)', async () => {
    let p = await open('/socios/beneficios/', { at: FIN.anyo });
    assert.deepEqual((await cards(p.page)).map((x) => x.id), ['navidad', 'earn'], 'Año Nuevo ya terminó');
    await p.ctx.close();
    p = await open('/socios/beneficios/', { at: '2027-01-12T10:00:00Z' });
    assert.deepEqual((await cards(p.page)).map((x) => x.id), ['earn']);
    await p.ctx.close();
  });

  it('sin bonos en marcha: mensaje claro, sin tarjetas', async () => {
    const { page, ctx, errors } = await open('/socios/beneficios/', { at: '2027-02-01T00:00:00Z' });
    assert.equal((await cards(page)).length, 0);
    assert.match(await page.textContent('[data-bonos]'), /Ahora no hay bonos/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('si algo falla al pintarlos: aviso para recargar, sin romper la página', async () => {
    const p = await s.newPage({ device: DESKTOP, token: tk });
    await p.page.clock.setFixedTime(new Date('2026-12-30T12:00:00Z'));
    await p.ctx.addInitScript(() => {
      // Rompe solo el formato de «Hasta el 5 de enero» (día y mes, sin año).
      const Real = Intl.DateTimeFormat;
      Intl.DateTimeFormat = function roto(loc, o = {}) {
        if (o.month === 'long' && o.day === 'numeric' && !o.year) throw new Error('Intl roto');
        return new Real(loc, o);
      };
    });
    await p.page.goto(`${s.web}/socios/beneficios/`);
    await p.page.waitForSelector('.side');
    assert.match(await p.page.textContent('[data-bonos]'), /No se pudieron cargar los bonos/);
    assert.deepEqual(p.errors, [], 'el fallo queda registrado, no rompe la página');
    await p.ctx.close();
  });

  it('nada de palabras quitadas ni promesas', async () => {
    const { page, ctx } = await open('/socios/beneficios/', { at: '2026-12-30T12:00:00Z' });
    const t = await page.textContent('main');
    assert.doesNotMatch(t, /premio|torneo|racha|garantiz|seguro que ganas|recomendado|copy ?trading/i);
    assert.match(await page.textContent('body'), /condiciones/);
    await ctx.close();
  });

  for (const [w, h] of [[320, 640], [390, 844]]) {
    it(`móvil ${w}px: sin desbordes y las cifras en una línea`, async () => {
      const { page, ctx, errors } = await open('/socios/beneficios/', { device: { ...MOBILE, viewport: { width: w, height: h } }, at: '2026-12-30T12:00:00Z' });
      assert.equal(await overflow(page), false);
      const lines = await page.$$eval('.offer__big', (l) => l.map((b) => {
        const r = document.createRange();
        r.selectNodeContents(b.firstChild);
        return r.getClientRects().length;
      }));
      assert.deepEqual(lines, [1, 1, 1]);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
});

describe('Bonos: «HOT» en el menú', () => {
  it('escritorio: «HOT» junto a Bonos (y ya no «BONUS») mientras haya alguno', async () => {
    const { page, ctx } = await open('/socios/ranking/', { at: '2026-12-30T12:00:00Z' });
    assert.deepEqual(await sideBadge(page), ['HOT']);
    await ctx.close();
  });

  it('escritorio: sin bonos en marcha, sin «HOT»', async () => {
    const { page, ctx } = await open('/socios/ranking/', { at: '2027-02-01T00:00:00Z' });
    assert.deepEqual(await sideBadge(page), []);
    await ctx.close();
  });

  it('móvil: «HOT» en Bonos dentro de «Más», y solo ahí', async () => {
    const { page, ctx, errors } = await open('/socios/ranking/', { device: MOBILE, at: '2026-12-30T12:00:00Z' });
    await page.click('[data-menu-open="mas"]');
    const hot = await page.$$eval('[data-sheet="mas"] .mmenu__tile', (t) => t.filter((a) => [...a.querySelectorAll('.mmenu__badge')].some((b) => b.textContent === 'HOT')).map((a) => a.getAttribute('href')));
    assert.deepEqual(hot, ['/socios/beneficios/']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('móvil: sin bonos en marcha, sin «HOT»', async () => {
    const { page, ctx } = await open('/socios/ranking/', { device: MOBILE, at: '2027-02-01T00:00:00Z' });
    await page.click('[data-menu-open="mas"]');
    assert.equal(await page.$$eval('[data-sheet="mas"] a[href="/socios/beneficios/"] .mmenu__badge', (b) => b.filter((x) => x.textContent === 'HOT').length), 0);
    await ctx.close();
  });
});
