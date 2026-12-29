// Popup «Elige tu alias» (main.js, showAliasPopup): a quien no tiene alias,
// como mucho una vez cada 24 horas, para salir con su nombre en el Ranking.
// Guardar (y que se vea en el menú), alias repetido (alias_taken, también en
// Mi perfil), alias no válido, «Ahora no», Escape, cuándo no sale (con alias,
// en Mi perfil, demo, master) y que cabe en móvil, 320 px y escritorio.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, overflow, start } from './ayuda.mjs';
import { createSession } from '../src/session.js';
import { SESSION_SECRET } from '../scripts/api-local.mjs';

const M320 = { ...MOBILE, viewport: { width: 320, height: 568 } };
let s;
before(async () => (s = await start()));
after(async () => s?.close());

const tokenFor = (acc, extra = {}) => createSession({ uid: acc.uid, acc: acc.id, at: Date.now(), stats: { exchange: 'lbank', deposited: true, deposit: { ok: true, amount: 150 }, lifetime: 1000, tierId: 'none' }, ...extra }, SESSION_SECRET, Date.now(), 12);
const POP = '[data-alias-pop] .alias-pop__card';

async function openPanel(acc, { device = MOBILE, path = '/socios/', extra = {}, before: prep } = {}) {
  const p = await s.newPage({ device, token: tokenFor(acc, extra) });
  if (prep) await p.ctx.addInitScript(prep);
  await p.page.goto(`${s.web}${path}`);
  return p;
}
const shows = async (page, ms = 4000) => page.waitForSelector(POP, { timeout: ms }).then(() => true, () => false);

describe('Popup del alias', () => {
  it('sin alias: sale (con el texto del Ranking) y el cursor ya está en la casilla', async () => {
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx, errors } = await openPanel(acc);
    assert.ok(await shows(page));
    const r = await page.evaluate(() => ({
      title: document.querySelector('.alias-pop__title').textContent,
      text: document.querySelector('.alias-pop__text').textContent,
      focus: document.activeElement?.classList.contains('alias-pop__input'),
      role: document.querySelector('.alias-pop__card').getAttribute('role'),
      modal: document.querySelector('.alias-pop__card').getAttribute('aria-modal'),
    }));
    assert.equal(r.title, 'Elige tu alias');
    assert.match(r.text, /Ranking semanal/);
    assert.match(r.text, /UID con asteriscos/);
    assert.deepEqual([r.focus, r.role, r.modal], [true, 'dialog', 'true']);
    // Se ve tal cual se escribe (la casilla del UID va en mayúsculas; esta no).
    assert.equal(await page.$eval('.alias-pop__input', (e) => getComputedStyle(e).textTransform), 'none');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('guardar: se guarda en el servidor, sale en el menú, se cierra y no vuelve', async () => {
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx } = await openPanel(acc, { device: DESKTOP });
    assert.ok(await shows(page));
    await page.fill('.alias-pop__input', '  Trader   Pro ');
    await page.click('.alias-pop__save');
    await page.waitForSelector('.alias-pop__msg.is-ok');
    assert.match(await page.textContent('.alias-pop__msg'), /¡Listo, Trader Pro! Así saldrás en el Ranking/);
    assert.equal((await s.api.accounts.byId(acc.id)).alias, 'Trader Pro');
    assert.match(await page.textContent('.side [data-me-sub]'), /Trader Pro/);
    await page.waitForSelector('[data-alias-pop]', { state: 'detached', timeout: 5000 });
    // Aunque se borre la marca de las 24 h: con alias, ya no sale.
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('xz_alias_pop:')).forEach((k) => localStorage.removeItem(k)));
    await page.reload();
    assert.equal(await shows(page, 2500), false);
    await ctx.close();
  });

  it('alias de otro socio (aunque cambien las mayúsculas): «ya lo tiene otro socio»', async () => {
    const taken = await memberAccount(s.api, { alias: null });
    await s.api.accounts.update(taken.id, { alias: 'Ballena' });
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx } = await openPanel(acc);
    assert.ok(await shows(page));
    await page.fill('.alias-pop__input', 'ballena');
    await page.click('.alias-pop__save');
    await page.waitForFunction(() => document.querySelector('.alias-pop__msg').textContent.length > 0);
    assert.equal(await page.textContent('.alias-pop__msg'), 'Ese alias ya lo tiene otro socio. Prueba con otro.');
    assert.equal(await page.locator(POP).count(), 1, 'sigue abierto para probar otro');
    assert.equal((await s.api.accounts.byId(acc.id)).alias ?? null, null);
    await page.fill('.alias-pop__input', 'Ballena 2');
    await page.click('.alias-pop__save');
    await page.waitForSelector('.alias-pop__msg.is-ok');
    assert.equal((await s.api.accounts.byId(acc.id)).alias, 'Ballena 2');
    await ctx.close();
  });

  it('Telegram (opcional): casilla con su nota de oculto; se guarda con el alias', async () => {
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx, errors } = await openPanel(acc);
    assert.ok(await shows(page));
    assert.match(await page.textContent('.alias-pop__tg-label'), /Tu Telegram\s*\(opcional\)/);
    assert.match(await page.textContent('.alias-pop__tg-note'), /Oculto: no sale en el Ranking ni lo ven otros socios/);
    assert.equal(await page.getAttribute('.alias-pop__tg input', 'placeholder'), '@usuario');
    await page.fill('.alias-pop__input[name="alias"]', 'Lobo');
    await page.fill('.alias-pop__tg input', 't.me/lobo_trader');
    await page.click('.alias-pop__save');
    await page.waitForSelector('.alias-pop__msg.is-ok');
    const saved = await s.api.accounts.byId(acc.id);
    assert.deepEqual([saved.alias, saved.telegram], ['Lobo', '@lobo_trader']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('Telegram vacío: solo el alias; Telegram mal: se avisa sin llamar al servidor', async () => {
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx } = await openPanel(acc);
    assert.ok(await shows(page));
    let posts = 0;
    page.on('request', (r) => r.url().includes('/api/perfil') && r.method() === 'POST' && posts++);
    await page.fill('.alias-pop__input[name="alias"]', 'Halcon');
    for (const bad of ['@abc', 'con espacio', '@ñandú12', '@9numero']) {
      await page.fill('.alias-pop__tg input', bad);
      await page.click('.alias-pop__save');
      assert.match(await page.textContent('.alias-pop__msg'), /usuario de Telegram no vale/, bad);
      assert.equal(await page.evaluate(() => document.activeElement?.name), 'telegram');
    }
    assert.equal(posts, 0);
    await page.fill('.alias-pop__tg input', '');
    await page.click('.alias-pop__save');
    await page.waitForSelector('.alias-pop__msg.is-ok');
    const saved = await s.api.accounts.byId(acc.id);
    assert.deepEqual([saved.alias, saved.telegram ?? null], ['Halcon', null]);
    await ctx.close();
  });

  it('Mi perfil: ver, guardar, cambiar y quitar el Telegram', async () => {
    const acc = await memberAccount(s.api, { alias: 'Aguila' });
    await s.api.accounts.update(acc.id, { telegram: '@aguila_real' });
    const { page, ctx, errors } = await openPanel(acc, { path: '/socios/perfil/' });
    const input = '[data-prof-telegram] input[name="telegram"]';
    const msg = '[data-prof-telegram] .prof__msg';
    await page.waitForFunction((sel) => document.querySelector(sel)?.value === '@aguila_real', input);
    assert.match(await page.textContent('[data-prof-telegram]'), /Está oculto: no sale en el Ranking ni lo ven otros socios/);
    await page.fill(input, 'https://t.me/Aguila_2026');
    await page.click('[data-prof-telegram] button[type="submit"]');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent === 'Telegram guardado.', msg);
    assert.equal(await page.inputValue(input), '@Aguila_2026');
    assert.equal((await s.api.accounts.byId(acc.id)).telegram, '@Aguila_2026');
    await page.fill(input, 'mal');
    await page.click('[data-prof-telegram] button[type="submit"]');
    assert.match(await page.textContent(msg), /no vale/);
    await page.fill(input, '');
    await page.click('[data-prof-telegram] button[type="submit"]');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent === 'Telegram quitado.', msg);
    assert.equal((await s.api.accounts.byId(acc.id)).telegram, null);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('en Mi perfil, el mismo aviso si el alias ya lo tiene otro', async () => {
    const taken = await memberAccount(s.api, { alias: null });
    await s.api.accounts.update(taken.id, { alias: 'Tiburon' });
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx } = await openPanel(acc, { path: '/socios/perfil/' });
    await page.waitForSelector('[data-prof-alias] input[name="alias"]');
    assert.equal(await shows(page, 2500), false, 'en Mi perfil no sale el popup');
    await page.fill('[data-prof-alias] input[name="alias"]', 'TIBURON');
    await page.click('[data-prof-alias] button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('[data-prof-alias] .prof__msg').textContent.length > 0);
    assert.equal(await page.textContent('[data-prof-alias] .prof__msg'), 'Ese alias ya lo tiene otro socio. Prueba con otro.');
    await ctx.close();
  });

  it('alias no válido: se avisa sin llamar al servidor', async () => {
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx } = await openPanel(acc);
    assert.ok(await shows(page));
    let posts = 0;
    page.on('request', (r) => r.url().includes('/api/perfil') && r.method() === 'POST' && posts++);
    for (const bad of ['a', '<b>hola</b>', '   ', '@pepe']) {
      await page.fill('.alias-pop__input', bad);
      await page.click('.alias-pop__save');
      assert.match(await page.textContent('.alias-pop__msg'), /de 2 a 20 letras o números/i, bad);
    }
    assert.equal(posts, 0);
    await ctx.close();
  });

  it('«Ahora no»: se cierra y no vuelve hasta 24 horas después', async () => {
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx } = await openPanel(acc);
    assert.ok(await shows(page));
    await page.click('.alias-pop__later');
    await page.waitForSelector('[data-alias-pop]', { state: 'detached' });
    await page.reload();
    assert.equal(await shows(page, 2500), false, 'antes de 24 h, no');
    await page.evaluate((id) => localStorage.setItem(`xz_alias_pop:${id}`, String(Date.now() - 23 * 3_600_000)), acc.id);
    await page.reload();
    assert.equal(await shows(page, 2500), false, 'a las 23 h, tampoco');
    await page.evaluate((id) => localStorage.setItem(`xz_alias_pop:${id}`, String(Date.now() - 24 * 3_600_000 - 1000)), acc.id);
    await page.reload();
    assert.ok(await shows(page), 'pasadas 24 h, otra vez');
    await ctx.close();
  });

  it('Escape, la X y tocar fuera lo cierran', async () => {
    const acc = await memberAccount(s.api, { alias: null });
    const { page, ctx } = await openPanel(acc);
    for (const how of ['escape', 'x', 'fuera']) {
      await page.evaluate((id) => localStorage.removeItem(`xz_alias_pop:${id}`), acc.id);
      await page.reload();
      assert.ok(await shows(page), how);
      if (how === 'escape') await page.keyboard.press('Escape');
      if (how === 'x') await page.click('.alias-pop__x');
      if (how === 'fuera') await page.mouse.click(5, 5);
      await page.waitForSelector('[data-alias-pop]', { state: 'detached' });
    }
    await ctx.close();
  });

  it('no sale: con alias, en la cuenta de prueba ni en la master', async () => {
    const withAlias = await memberAccount(s.api, { alias: null });
    await s.api.accounts.update(withAlias.id, { alias: 'YaTengo' });
    const a = await openPanel(withAlias);
    assert.equal(await shows(a.page, 2500), false);
    await a.ctx.close();
    const master = await memberAccount(s.api, { master: true, alias: null });
    const m = await openPanel(master, { extra: { master: true } });
    assert.equal(await shows(m.page, 2500), false);
    await m.ctx.close();
    const demoTok = createSession({ uid: 'PACOMASTER', demo: true, at: Date.now(), stats: { exchange: 'lbank', deposited: true, lifetime: 1000 } }, SESSION_SECRET, Date.now(), 12);
    const d = await s.newPage({ device: MOBILE, token: demoTok });
    await d.page.goto(`${s.web}/socios/`);
    assert.equal(await shows(d.page, 2500), false);
    await d.ctx.close();
  });

  for (const [name, device] of [['móvil', MOBILE], ['320 px', M320], ['escritorio', DESKTOP]]) {
    it(`cabe entero en ${name}`, async () => {
      const acc = await memberAccount(s.api, { alias: null });
      const { page, ctx } = await openPanel(acc, { device });
      assert.ok(await shows(page));
      await page.waitForTimeout(400);
      const box = await page.locator(POP).boundingBox();
      const vp = page.viewportSize();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height, JSON.stringify({ box, vp }));
      assert.equal(await overflow(page), false);
      await ctx.close();
    });
  }
});
