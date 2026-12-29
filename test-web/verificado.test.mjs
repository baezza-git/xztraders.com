// Arriba, al lado de YouTube: «✓ LBANK verificado» (o BingX) si la cuenta del
// exchange está verificada; «LBANK sin verificar» (en ámbar) si no, que lleva a la verificación
// del UID del Inicio (/socios/#tareas). Lo pidió el dueño el 29-12-2026.
// Sale del token de la sesión; se repinta al verificarse; demo: nada; cabe en
// todos los anchos (la foto del perfil no se sale).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { SESSION_SECRET } from '../scripts/api-local.mjs';
import { createSession } from '../src/session.js';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';

let s;
let acc;
before(async () => {
  s = await start();
  acc = await memberAccount(s.api);
});
after(async () => s?.close());

const tok = (extra = {}, opts = {}) => memberToken({ acc: acc.id, uid: acc.uid, extra, ...opts });
async function open(token, { path = '/socios/ranking/', device = DESKTOP, routes = [] } = {}) {
  const p = await s.newPage({ device, token, routes });
  await p.page.goto(`${s.web}${path}`);
  await p.page.waitForSelector('[data-verify]', { state: 'attached' });
  await p.page.waitForTimeout(200);
  return p;
}
const badge = (page) => page.$eval('[data-verify]', (b) => ({
  hidden: b.hidden || getComputedStyle(b).display === 'none',
  text: b.innerText.trim(),
  href: b.getAttribute('href'),
  ok: b.classList.contains('is-ok'),
  pending: b.classList.contains('is-pending'),
  label: b.getAttribute('aria-label'),
  afterYoutube: b.previousElementSibling?.hasAttribute('data-live') === true,
}));

describe('Verificado: qué dice', () => {
  it('cuenta verificada de LBANK: «LBANK verificado», en verde, sin enlace, justo después de YouTube', async () => {
    const { page, ctx, errors } = await open(tok());
    const b = await badge(page);
    assert.deepEqual(b, { hidden: false, text: 'LBANK verificado', href: null, ok: true, pending: false, label: 'Cuenta de LBANK verificada', afterYoutube: true });
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('cuenta verificada de BingX: «BingX verificado»', async () => {
    const { page, ctx } = await open(tok({}, { exchange: 'bingx' }));
    const b = await badge(page);
    assert.equal(b.text, 'BingX verificado');
    assert.equal(b.label, 'Cuenta de BingX verificada');
    await ctx.close();
  });

  for (const pending of ['not_registered', 'not_direct', 'not_member']) {
    it(`sin verificar (${pending}): «Sin verificar», en ámbar, lleva a la verificación`, async () => {
      const { page, ctx, errors } = await open(tok({ pending }, { deposited: false }));
      const b = await badge(page);
      assert.deepEqual(b, { hidden: false, text: 'LBANK sin verificar', href: '/socios/#tareas', ok: false, pending: true, label: 'Cuenta de LBANK sin verificar: verifica tu UID', afterYoutube: true });
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('BingX sin verificar: «BingX sin verificar»; en el móvil, solo el nombre, en ámbar', async () => {
    const t = tok({ pending: 'not_registered' }, { exchange: 'bingx', deposited: false });
    const { page, ctx } = await open(t);
    assert.equal((await badge(page)).text, 'BingX sin verificar');
    await ctx.close();
    const m = await open(t, { device: MOBILE });
    const b = await badge(m.page);
    assert.equal(b.text, 'BingX');
    assert.equal(b.pending, true);
    assert.equal(b.href, '/socios/#tareas');
    const color = await m.page.$eval('[data-verify]', (n) => getComputedStyle(n).color);
    assert.equal(color, 'rgb(255, 195, 92)', 'ámbar');
    await m.ctx.close();
  });

  it('cuenta de demostración: no sale', async () => {
    const now = Date.now();
    const demo = createSession({ uid: 'DEMO', at: now, demo: true, stats: JSON.parse(atob(tok().split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).stats }, SESSION_SECRET, now, 12);
    const { page, ctx, errors } = await open(demo);
    assert.equal((await badge(page)).hidden, true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Verificado: «Sin verificar» lleva a verificar', () => {
  it('desde otra página: al Inicio, a la verificación del UID («Ya me he registrado»), a la vista', async () => {
    const { page, ctx, errors } = await open(tok({ pending: 'not_registered' }, { deposited: false }));
    await page.click('[data-verify]');
    await page.waitForURL(/\/socios\/#tareas$/);
    const recheck = page.getByRole('button', { name: 'Ya me he registrado' });
    await recheck.waitFor();
    await page.waitForTimeout(300);
    const top = await page.$eval('[data-tasks-sec]', (n) => n.getBoundingClientRect().top);
    assert.ok(top >= -5 && top < 200, `la verificación a la vista (top ${top})`);
    assert.equal(await recheck.isVisible(), true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('al verificarse («Ya me he registrado» y ya sale como socio), pasa solo a «LBANK verificado»', async () => {
    const verified = tok();
    let profile = null; // el panel que ya tiene la página, ya sin «pending»
    const routes = [[/\/api\/login$/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, token: verified, profile }) })]];
    const { page, ctx, errors } = await open(tok({ pending: 'not_registered' }, { deposited: false }), { path: '/socios/', routes });
    assert.equal((await badge(page)).text, 'LBANK sin verificar');
    await page.getByRole('button', { name: 'Ya me he registrado' }).waitFor();
    profile = await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find((k) => k.endsWith(':me'));
      const p = JSON.parse(sessionStorage.getItem(key)).profile;
      return { ...p, pending: null, tasks: (p.tasks || []).map((t) => (t.id === 'registro' ? { ...t, done: true } : t)) };
    });
    await page.getByRole('button', { name: 'Ya me he registrado' }).click();
    await page.waitForFunction(() => document.querySelector('[data-verify]')?.classList.contains('is-ok'));
    const b = await badge(page);
    assert.equal(b.text, 'LBANK verificado');
    assert.equal(b.href, null);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Verificado: cabe en el menú', () => {
  for (const width of [320, 360, 390, 430]) {
    for (const pending of [null, 'not_registered']) {
      it(`${width} px, ${pending ? 'sin verificar' : 'verificado'}: sin desborde y la foto del perfil a la vista`, async () => {
        const device = { ...MOBILE, viewport: { width, height: 700 } };
        const { page, ctx, errors } = await open(tok(pending ? { pending } : {}, { deposited: !pending }), { device });
        await page.waitForTimeout(300);
        assert.equal(await overflow(page), false);
        const r = await page.evaluate(() => {
          const inner = document.querySelector('.nav__inner');
          const box = (q) => document.querySelector(q)?.getBoundingClientRect();
          return { fits: inner.scrollWidth <= inner.clientWidth, me: box('.dash-nav__me').right, v: box('[data-verify]'), trade: box('.dash-nav__trade') };
        });
        assert.ok(r.fits, 'el menú de arriba no se sale');
        assert.ok(r.me <= width, `la foto se ve (${r.me} de ${width})`);
        assert.ok(r.v.width > 0 && r.v.right <= r.trade.left, 'el aviso se ve, antes de «Operar»');
        assert.deepEqual(errors, []);
        await ctx.close();
      });
    }
  }

  it('en escritorio, con el menú lateral: sin desborde', async () => {
    const { page, ctx } = await open(tok({ pending: 'not_registered' }, { deposited: false }));
    assert.equal(await overflow(page), false);
    await ctx.close();
  });
});
