// Área de socios: sin buscador; arriba, «DIRECTOS» (a la pestaña de directos
// de YouTube) o «EN DIRECTO» en rojo (al directo) según GET /api/directo.
// Móvil, 320 px y escritorio, sin salirse; si el servidor falla o manda algo
// raro, «DIRECTOS» (nunca un «EN DIRECTO» falso ni un enlace fuera de YouTube).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';

const STREAMS = 'https://www.youtube.com/@baezza/streams';
const WATCH = 'https://www.youtube.com/watch?v=LiVe_-12345';
const SMALL = { ...MOBILE, viewport: { width: 320, height: 640 } };

let s;
let tk;
before(async () => {
  s = await start();
  const acc = await memberAccount(s.api);
  tk = memberToken({ acc: acc.id, uid: acc.uid });
});
after(async () => s?.close());

// La respuesta de /api/directo (o una función que la da), y las veces que se pide.
function directo(answer) {
  const asked = [];
  const route = [/\/api\/directo/, (r) => {
    asked.push(Date.now());
    const a = typeof answer === 'function' ? answer() : answer;
    if (a === 'abort') return r.abort();
    if (typeof a === 'number') return r.fulfill({ status: a, body: 'error' });
    return r.fulfill({ json: a });
  }];
  return { route, asked };
}
const OFF = { ok: true, live: false, url: STREAMS };
const ON = { ok: true, live: true, url: WATCH };

async function open(device, answer, path = '/socios/') {
  const d = directo(answer);
  const { page, ctx, errors } = await s.newPage({ device, token: tk, routes: [d.route] });
  await page.goto(`${s.web}${path}`);
  await page.waitForSelector('[data-live]');
  return { page, ctx, errors, asked: d.asked };
}
const state = (page) => page.$eval('[data-live]', (b) => {
  const c = getComputedStyle(b);
  const r = b.getBoundingClientRect();
  return { text: b.innerText.trim(), href: b.href, target: b.target, rel: b.rel, live: b.classList.contains('is-live'), bg: c.backgroundColor, visible: r.width > 0 && c.display !== 'none' && c.visibility !== 'hidden', left: r.left, right: r.right, vw: innerWidth };
});
const waitText = (page, text) => page.waitForFunction((t) => document.querySelector('[data-live]')?.innerText.trim() === t, text, { timeout: 5000 });

describe('área de socios: buscador fuera, directos dentro', () => {
  it('ya no hay buscador (ni botón ni Ctrl+K)', async () => {
    const { page, ctx } = await open(DESKTOP, OFF);
    assert.equal(await page.$('.cmdk-btn, .cmdk'), null);
    await page.keyboard.press('Control+k');
    await page.keyboard.press('Meta+k');
    assert.equal(await page.$('.cmdk, [role="dialog"][aria-label*="Buscar"]'), null);
    assert.doesNotMatch(await page.content(), /Buscar sección/);
    await ctx.close();
  });

  for (const [name, device] of [['móvil', MOBILE], ['320 px', SMALL], ['escritorio', DESKTOP]]) {
    it(`${name}: sin directo, «DIRECTOS» discreto que lleva a la pestaña de directos (sin salirse)`, async () => {
      const { page, ctx, errors } = await open(device, OFF);
      await waitText(page, 'DIRECTOS');
      const b = await state(page);
      assert.equal(b.visible, true);
      assert.equal(b.live, false);
      assert.equal(b.href, STREAMS);
      assert.equal(b.target, '_blank');
      assert.match(b.rel, /noopener/);
      assert.ok(b.left >= 0 && b.right <= b.vw, `cabe: ${b.left}-${b.right} de ${b.vw}`);
      assert.equal(await overflow(page), false);
      // Lo de la derecha (Operar y la foto) tampoco se sale.
      const outside = await page.$$eval('.dash-nav > *', (els) => els.filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > innerWidth + 1).length);
      assert.equal(outside, 0);
      assert.deepEqual(errors, []);
      await ctx.close();
    });

    it(`${name}: en directo, «EN DIRECTO» en rojo que lleva al directo (sin salirse)`, async () => {
      const { page, ctx, errors } = await open(device, ON);
      await waitText(page, 'EN DIRECTO');
      await page.waitForTimeout(400); // el paso de gris a rojo dura 0,15 s
      const b = await state(page);
      assert.equal(b.live, true);
      assert.equal(b.href, WATCH);
      const [r, g, bl] = b.bg.match(/\d+/g).map(Number);
      assert.ok(r > 200 && g < 80 && bl < 80, `rojo: ${b.bg}`);
      assert.ok(b.left >= 0 && b.right <= b.vw);
      assert.equal(await overflow(page), false);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('en otras páginas del área de socios también está', async () => {
    for (const path of ['/socios/cashback/', '/socios/academia/', '/socios/perfil/']) {
      const { page, ctx } = await open(MOBILE, ON, path);
      await waitText(page, 'EN DIRECTO');
      await ctx.close();
    }
  });

  it('si el servidor falla o no responde: «DIRECTOS» (nunca EN DIRECTO)', async () => {
    for (const answer of [500, 'abort', { ok: false, code: 'unavailable' }, 'no es json']) {
      const { page, ctx, errors } = await open(MOBILE, answer);
      await page.waitForTimeout(400);
      const b = await state(page);
      assert.equal(b.text, 'DIRECTOS', String(answer));
      assert.equal(b.live, false);
      assert.equal(b.href, STREAMS);
      assert.deepEqual(errors.filter((e) => !/Failed to load resource|net::ERR/.test(e)), [], String(answer));
      await ctx.close();
    }
  });

  it('seguridad: un enlace raro del servidor no se usa (solo directos de YouTube)', async () => {
    for (const url of ['javascript:alert(1)', 'https://evil.com/watch?v=LiVe_-12345', 'https://www.youtube.com.evil.com/watch?v=LiVe_-12345', 'https://www.youtube.com/watch?v=LiVe_-12345&x=1', 'https://www.youtube.com/@otro/streams', null, 42]) {
      const { page, ctx } = await open(MOBILE, { ok: true, live: true, url });
      await page.waitForTimeout(400);
      const b = await state(page);
      assert.equal(b.text, 'DIRECTOS', String(url));
      assert.equal(b.href, STREAMS, String(url));
      await ctx.close();
    }
  });

  it('se actualiza solo: empieza y termina el directo (al volver a la pestaña o cada 2 min)', async () => {
    let answer = OFF;
    const { page, ctx, asked } = await open(MOBILE, () => answer);
    await waitText(page, 'DIRECTOS');
    answer = ON;
    // Vuelve a la pestaña: pregunta otra vez.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitText(page, 'EN DIRECTO');
    assert.equal((await state(page)).href, WATCH);
    answer = OFF;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitText(page, 'DIRECTOS');
    assert.equal((await state(page)).href, STREAMS);
    assert.ok(asked.length >= 3);
    await ctx.close();
  });

  it('cada 2 minutos vuelve a mirar (con el reloj adelantado)', async () => {
    let answer = OFF;
    const d = directo(() => answer);
    const { page, ctx } = await s.newPage({ device: MOBILE, token: tk, routes: [d.route] });
    await page.clock.install();
    await page.goto(`${s.web}/socios/`);
    await waitText(page, 'DIRECTOS');
    const before = d.asked.length;
    answer = ON;
    await page.clock.runFor(2 * 60_000 + 1000);
    await waitText(page, 'EN DIRECTO');
    assert.ok(d.asked.length > before);
    await ctx.close();
  });
});
