// Ranking semanal (/socios/ranking/, main.js initRanking, GET /api/ranking):
// la pestaña en el menú (escritorio y «Más» del móvil), el podio y la lista
// con los nombres que manda el servidor (alias o UID con asteriscos), «tu
// puesto» con lo que te falta, la cuenta atrás, la semana vacía, los socios
// de BingX, el servidor caído, nombres con HTML (solo texto) y que no se
// salga en móvil, 320 px y escritorio.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberToken, overflow, start } from './ayuda.mjs';
import { RANKING, weekStart } from '../src/ranking.js';

const M320 = { ...MOBILE, viewport: { width: 320, height: 640 } };
let s;
before(async () => (s = await start()));
after(async () => s?.close());

const WEEK = () => weekStart(Date.now());
const NAMES = ['Carlos', 'LB****Q2', 'TraderMadrid', '98****41', 'Lucía_fx', '12****78', 'Pablo'];
const VOLS = [184320.55, 152010.1, 98230, 61200, 40110, 22050.9, 15200];
const saved = (meAt = 5) => ({
  semana: WEEK(),
  actualizado: Date.now() - 600_000,
  filas: NAMES.map((n, i) => ({ id: i === meAt ? 'acc-test' : `x${i}`, uid: `LBA90000${i}`, nombre: n, volumen: VOLS[i] })),
});
const json = (body, status = 200) => (r) => r.fulfill({ status, contentType: 'application/json', body: typeof body === 'string' ? body : JSON.stringify(body) });
const view = (extra = {}) => ({ ok: true, semana: WEEK(), fin: WEEK() + 7 * 864e5, actualizado: Date.now(), total: 0, top: [], yo: null, ...extra });

async function open(device, { token = memberToken(), routes = [] } = {}) {
  const p = await s.newPage({ device, token, routes });
  await p.page.goto(`${s.web}/socios/ranking/`);
  await p.page.waitForFunction(() => !document.querySelector('[data-rk-me]').hidden || !document.querySelector('[data-rk-msg]').hidden && !/Cargando/.test(document.querySelector('[data-rk-msg]').textContent));
  return p;
}
const read = (page) =>
  page.evaluate(() => {
    const t = (sel) => document.querySelector(sel)?.textContent.trim() ?? null;
    const box = (e) => e.getBoundingClientRect();
    const pod = [...document.querySelectorAll('.rk-step')];
    const rows = [...document.querySelectorAll('.rk-row')];
    return {
      podium: pod.map((li) => [li.querySelector('.rk-step__name').firstChild.textContent, li.querySelector('.rk-step__vol').textContent, li.className]),
      rows: rows.map((li) => [li.querySelector('.rk-row__pos').textContent, li.querySelector('.rk-row__name').firstChild.textContent, li.querySelector('.rk-row__vol').textContent, li.classList.contains('is-me')]),
      meHidden: document.querySelector('[data-rk-me]').hidden,
      mePos: t('[data-rk-me-pos]'),
      meTitle: t('[data-rk-me-title]'),
      meSub: t('[data-rk-me-sub]'),
      trade: document.querySelector('[data-rk-trade]').href,
      tradeHidden: document.querySelector('[data-rk-trade]').hidden,
      empty: !document.querySelector('[data-rk-empty]').hidden,
      listHidden: document.querySelector('[data-rk-list]').hidden,
      msg: document.querySelector('[data-rk-msg]').hidden ? null : t('[data-rk-msg]'),
      clock: document.querySelector('[data-rk-clock]').hidden ? null : t('.rk-clock__units').replace(/\s+/g, ''),
      firstHigher: pod.length === 3 ? box(pod[1].querySelector('.rk-step__base')).height > box(pod[0].querySelector('.rk-step__base')).height : null,
      fits: [...document.querySelectorAll('.rk-me, .rk-step, .rk-row, .rk-clock')].every((e) => box(e).right <= innerWidth + 0.5 && box(e).left >= -0.5),
      html: document.querySelector('[data-rk]').innerHTML,
    };
  });

describe('Ranking: pestaña nueva', () => {
  it('en el menú de escritorio (General, con HOT) y en «Más» del móvil', async () => {
    const d = await s.newPage({ device: DESKTOP, token: memberToken() });
    await d.page.goto(`${s.web}/socios/`);
    const link = d.page.locator('.side a[href="/socios/ranking/"]');
    assert.equal(await link.count(), 1);
    assert.match(await link.textContent(), /Ranking/);
    assert.match(await link.textContent(), /HOT/);
    await d.ctx.close();
    const m = await s.newPage({ device: MOBILE, token: memberToken() });
    await m.page.goto(`${s.web}/socios/`);
    await m.page.click('[data-menu-open="mas"]');
    const item = m.page.locator('.mmenu a[href="/socios/ranking/"]');
    await item.waitFor();
    assert.match(await item.textContent(), /Ranking/);
    await m.ctx.close();
  });
  it('desde la API local de verdad: el podio, la lista y tu puesto', async () => {
    await s.api.store.set(RANKING.key, saved());
    const { page, ctx, errors } = await open(MOBILE, { token: memberToken({ uid: 'LBA900005' }) });
    const r = await read(page);
    assert.deepEqual(r.podium.map((p) => p[0]), ['LB****Q2', 'Carlos', 'TraderMadrid'], 'podio: 2.º, 1.º, 3.º');
    assert.equal(r.podium[1][1], '≈ 184.320 USDT', 'redondeado a la baja');
    assert.ok(r.firstHigher, 'el 1.º, más alto');
    assert.deepEqual(r.rows.map((x) => x[0]), ['4', '5', '6', '7']);
    assert.deepEqual(r.rows[2], ['6', '12****78', '≈ 22.050 USDT', true]);
    assert.equal(r.mePos, '#6');
    assert.equal(r.meTitle, 'Vas el 6.º · ≈ 22.050 USDT');
    assert.equal(r.meSub, 'Te faltan ≈ 18.060 USDT para el 5.º puesto.');
    assert.match(r.trade, /lbank\.com/);
    assert.match(r.clock, /^\d+d\d{2}h\d{2}min$/);
    assert.ok(!r.html.includes('LBA900005'), 'nunca el UID entero');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Ranking: cada caso', () => {
  const top = (n = 7, meAt = -1) => NAMES.slice(0, n).map((nombre, i) => ({ puesto: i + 1, nombre, volumen: VOLS[i], ...(i === meAt ? { yo: true } : {}) }));

  it('el 1.º: «Nadie ha movido más» y su medalla de oro', async () => {
    const body = view({ total: 7, top: top(7, 0), yo: { puesto: 1, nombre: 'Carlos', volumen: VOLS[0], faltan: 0 } });
    const { page, ctx } = await open(DESKTOP, { routes: [[/\/api\/ranking/, json(body)]] });
    const r = await read(page);
    assert.equal(r.meTitle, 'Vas el 1.º · ≈ 184.320 USDT');
    assert.equal(r.meSub, 'Nadie ha movido más esta semana.');
    assert.match(r.podium[1][2], /rk-step--1 is-me/);
    assert.ok(await page.locator('.rk-me.is-top').count());
    await ctx.close();
  });
  it('sin operar esta semana: «Aún no estás» y el botón para operar', async () => {
    const { page, ctx } = await open(MOBILE, { routes: [[/\/api\/ranking/, json(view({ total: 2, top: top(2) }))]] });
    const r = await read(page);
    assert.equal(r.mePos, '—');
    assert.equal(r.meTitle, 'Aún no estás en el ranking.');
    assert.equal(r.tradeHidden, false);
    assert.equal(r.podium.length, 2);
    assert.equal(r.listHidden, true, 'con 3 o menos, sin lista');
    await ctx.close();
  });
  it('semana vacía: el aviso de que acaba de empezar, sin podio', async () => {
    const { page, ctx } = await open(MOBILE, { routes: [[/\/api\/ranking/, json(view())]] });
    const r = await read(page);
    assert.equal(r.empty, true);
    assert.deepEqual(r.podium, []);
    await ctx.close();
  });
  it('socio de BingX: el ranking es de LBANK (sin botón de operar)', async () => {
    const { page, ctx } = await open(MOBILE, { token: memberToken({ exchange: 'bingx', uid: '1234567' }), routes: [[/\/api\/ranking/, json(view({ total: 3, top: top(3) }))]] });
    const r = await read(page);
    assert.equal(r.meTitle, 'El ranking es de los socios de LBANK.');
    assert.equal(r.tradeHidden, true);
    await ctx.close();
  });
  it('lo que falta se redondea hacia arriba (nunca «0»)', async () => {
    const body = view({ total: 3, top: top(3, 2), yo: { puesto: 3, nombre: 'TraderMadrid', volumen: 98230, faltan: 0.2 } });
    const { page, ctx } = await open(MOBILE, { routes: [[/\/api\/ranking/, json(body)]] });
    assert.equal((await read(page)).meSub, 'Te faltan ≈ 1 USDT para el 2.º puesto.');
    await ctx.close();
  });
  it('millones: en «M», redondeado a la baja', async () => {
    const body = view({ total: 1, top: [{ puesto: 1, nombre: 'Ballena', volumen: 12_389_000 }] });
    const { page, ctx } = await open(MOBILE, { routes: [[/\/api\/ranking/, json(body)]] });
    assert.equal((await read(page)).podium[0][1], '≈ 12,3 M USDT');
    await ctx.close();
  });
  it('un nombre con HTML se pinta como texto; filas rotas se ignoran', async () => {
    const body = view({ total: 3, top: [{ puesto: 1, nombre: '<img src=x onerror=alert(1)>', volumen: 10 }, { puesto: 2, nombre: null, volumen: 5 }, { puesto: 'x', nombre: 'Y', volumen: 1 }] });
    const { page, ctx, errors } = await open(MOBILE, { routes: [[/\/api\/ranking/, json(body)]] });
    const r = await read(page);
    assert.equal(r.podium.length, 1);
    assert.equal(r.podium[0][0], '<img src=x onerror=alert(1)>');
    assert.equal(await page.locator('[data-rk] img').count(), 0);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('servidor caído, sin JSON o con error: un aviso, sin romper la página', async () => {
    for (const fn of [json({ ok: false, code: 'unavailable' }, 500), json('no-json'), (r) => r.abort()]) {
      const { page, ctx, errors } = await open(MOBILE, { routes: [[/\/api\/ranking/, fn]] });
      const r = await read(page);
      assert.equal(r.msg, 'No hemos podido cargar el ranking. Inténtalo en unos minutos.');
      assert.equal(r.meHidden, true);
      assert.deepEqual(errors.filter((e) => !/Failed to fetch|ERR_FAILED/.test(e)), []);
      await ctx.close();
    }
  });
  it('sesión caducada (no_session): a acceder', async () => {
    const p = await s.newPage({ device: MOBILE, token: memberToken(), routes: [[/\/api\/ranking/, json({ ok: false, code: 'no_session' })]] });
    await p.page.goto(`${s.web}/socios/ranking/`);
    await p.page.waitForURL((u) => !u.pathname.startsWith('/socios/ranking'));
    await p.ctx.close();
  });
  it('atrasado: lo dice, pero enseña el ranking', async () => {
    const { page, ctx } = await open(MOBILE, { routes: [[/\/api\/ranking/, json(view({ total: 3, top: top(3), atrasado: true }))]] });
    const r = await read(page);
    assert.match(r.msg, /sin actualizarse/);
    assert.equal(r.podium.length, 3);
    await ctx.close();
  });
});

describe('Ranking: no se sale', () => {
  for (const [name, device] of [['móvil', MOBILE], ['320 px', M320], ['escritorio', DESKTOP]]) {
    it(name, async () => {
      const long = view({ total: 7, top: top7(), yo: { puesto: 5, nombre: 'Lucía_fx', volumen: 40110, faltan: 21090 } });
      long.top[0].nombre = 'NombreMuyLargoDeVeinte';
      long.top[4].volumen = 9_999_999.99;
      const { page, ctx, errors } = await open(device, { routes: [[/\/api\/ranking/, json(long)]] });
      const r = await read(page);
      assert.equal(await overflow(page), false);
      assert.ok(r.fits, 'todo dentro de la pantalla');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
});

function top7() {
  return NAMES.map((nombre, i) => ({ puesto: i + 1, nombre, volumen: VOLS[i], ...(i === 4 ? { yo: true } : {}) }));
}
