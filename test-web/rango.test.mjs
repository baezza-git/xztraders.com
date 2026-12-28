// Rango de trader fuera del ranking y fotos en el ranking: el rango en el
// panel de inicio y en Mi perfil (lo calcula el servidor por el volumen
// acumulado; sin volumen no sale) y la foto de perfil de los socios en el
// podio y la lista (se pide aparte; si no llega o es rara, la inicial).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';
import { RANKING, photoRef, weekStart } from '../src/ranking.js';
import { resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { SESSION_SECRET } from '../scripts/api-local.mjs';

let s;
before(async () => (s = await start()));
after(async () => s?.close());
const ENV = { SESSION_SECRET };
// JPEG pequeño de verdad (1×1).
const JPEG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

describe('Rango en el panel de inicio', () => {
  it('«Rango de trader», el rango y lo que falta para el siguiente, con enlace al ranking', async () => {
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, token: memberToken({ lifetime: 25_000 }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('[data-home-rank]:not([hidden])');
    assert.equal(await page.textContent('[data-home-rank]'), '≈ 15.000 de Vol. Trading para Hierro IIIVer ranking');
    assert.equal(await page.textContent('[data-tier-name]'), 'Hierro IV');
        assert.equal(await page.getAttribute('[data-home-rank] a', 'href'), '/socios/ranking/');
    assert.equal(await overflow(page), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('más arriba: lo que falta para Plata II; Leyenda: «El rango más alto»', async () => {
    for (const [lifetime, text] of [[1_650_000, '≈ 250.000 de Vol. Trading para Plata IIVer ranking'], [2e9, 'El rango más alto.Ver ranking']]) {
      const { page, ctx } = await s.newPage({ device: DESKTOP, token: memberToken({ lifetime }) });
      await page.goto(`${s.web}/socios/`);
      await page.waitForSelector('[data-home-rank]:not([hidden])');
      assert.equal(await page.textContent('[data-home-rank]'), text);
      await ctx.close();
    }
  });
  it('sin operar nunca: no sale', async () => {
    const { page, ctx } = await s.newPage({ device: MOBILE, token: memberToken({ lifetime: 0 }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('[data-tier-lead]');
    await page.waitForTimeout(800);
    assert.equal(await page.locator('[data-home-rank]').isHidden(), true);
    await ctx.close();
  });
});

describe('Rango en lugar de «Nivel XZ …»', () => {
  it('el panel: «Rango Hierro IV» en el título y en la tarjeta; en el menú, tu rango', async () => {
    for (const device of [MOBILE, DESKTOP]) {
      const { page, ctx, errors } = await s.newPage({ device, token: memberToken({ lifetime: 25_000, extra: { rango: 'Hierro IV' } }) });
      await page.goto(`${s.web}/socios/`);
      await page.waitForSelector('[data-home-rank]:not([hidden])');
      assert.equal((await page.textContent('.levelbox__title')).replace(/\s+/g, ' ').trim(), 'Rango Hierro IV');
      assert.equal(await page.textContent('[data-card-tier]'), 'HIERRO IV');
      assert.equal(await page.textContent('[data-home-rank]'), '≈ 15.000 de Vol. Trading para Hierro IIIVer ranking', 'sin repetir el rango');
      if (device === DESKTOP) assert.match(await page.locator('.side').textContent(), /Hierro IV/);
      assert.ok(!/XZ (HIERRO|SOCIO|BRONCE)/.test(await page.textContent('body')), 'ningún «XZ HIERRO»');
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  });
  it('sin volumen: «Sin rango»; sesión antigua sin rango: el nivel sin «XZ»', async () => {
    let { page, ctx } = await s.newPage({ device: DESKTOP, token: memberToken({ lifetime: 0 }) });
    await page.goto(`${s.web}/socios/`);
    await page.waitForSelector('[data-tier-lead]');
    await page.waitForFunction(() => document.querySelector('[data-tier-name]').textContent === 'Sin rango');
    assert.equal(await page.textContent('[data-card-tier]'), 'SIN RANGO');
    assert.match(await page.locator('.side').textContent(), /Sin rango/);
    await ctx.close();
    ({ page, ctx } = await s.newPage({ device: DESKTOP, token: memberToken({ lifetime: 150_000, extra: { tierId: 'bronce' } }) }));
    await page.goto(`${s.web}/socios/perfil/`);
    await page.waitForSelector('.side');
    assert.match(await page.locator('.side').textContent(), /Bronce/);
    assert.doesNotMatch(await page.locator('.side').textContent(), /XZ BRONCE/);
    await ctx.close();
  });
});

describe('Rango en Mi perfil', () => {
  it('debajo del alias, con lo que falta', async () => {
    const acc = await memberAccount(s.api, { alias: 'Rangos' });
    const token = createSession({ uid: acc.uid, acc: acc.id, at: Date.now(), stats: { exchange: 'lbank', deposited: true, deposit: { ok: true, amount: 150 }, lifetime: 120_000 } }, SESSION_SECRET, Date.now(), 12);
    for (const device of [MOBILE, DESKTOP]) {
      const { page, ctx, errors } = await s.newPage({ device, token });
      await page.goto(`${s.web}/socios/perfil/`);
      await page.waitForSelector('[data-prof-rank]:not([hidden])');
      assert.equal(await page.textContent('[data-prof-rank]'), 'Rango de traderBronce V≈ 130.000 de Vol. Trading para Bronce IVVer ranking');
      const name = await page.locator('[data-prof-name]').boundingBox();
      const rank = await page.locator('[data-prof-rank]').boundingBox();
      assert.ok(rank.y >= name.y + name.height - 1, 'debajo del alias');
      assert.equal(await overflow(page), false);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  });
});

describe('Fotos de perfil en el ranking', () => {
  const seed = async () => {
    const filas = [
      { id: 'fx1', uid: 'LBA700001', nombre: 'ConFoto', volumen: 90_000, total: 90_000, foto: true },
      { id: 'fx2', uid: 'LBA700002', nombre: 'SinFoto', volumen: 50_000, total: 50_000 },
      { id: 'fx3', uid: 'LBA700003', nombre: 'Borrada', volumen: 40_000, total: 40_000, foto: true },
      { id: 'fx4', uid: 'LBA700004', nombre: 'Fila', volumen: 30_000, total: 30_000, foto: true },
    ];
    await s.api.store.set(RANKING.key, { semana: weekStart(Date.now()), actualizado: Date.now(), filas });
    await s.api.store.set('v1/fx1', { type: 'image/jpeg', data: JPEG_B64 });
    await s.api.store.set('v1/fx4', { type: 'image/jpeg', data: JPEG_B64 });
    resetState();
  };
  it('salen en el podio y en la lista; sin foto (o borrada), la inicial', async () => {
    await seed();
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, token: memberToken() });
    await page.goto(`${s.web}/socios/ranking/`);
    await page.waitForSelector('.rk-row .rk-av img');
    await page.waitForTimeout(400);
    const avs = await page.evaluate(() =>
      [...document.querySelectorAll('.rk-step, .rk-row')].map((li) => {
        const av = li.querySelector('.rk-av');
        const img = av.querySelector('img');
        return [li.querySelector('.rk-step__name, .rk-row__name').firstChild.textContent, img ? img.src.slice(0, 23) : av.textContent, Boolean(img && img.naturalWidth)];
      })
    );
    assert.deepEqual(avs, [['SinFoto', 'S', false], ['ConFoto', 'data:image/jpeg;base64,', true], ['Borrada', 'B', false], ['Fila', 'data:image/jpeg;base64,', true]]);
    assert.equal(await page.$eval('.rk-step--1 .rk-av', (e) => getComputedStyle(e).color), 'rgba(0, 0, 0, 0)', 'la inicial no se ve debajo');
    assert.ok(!(await page.content()).includes('fx1'), 'ni el id de la cuenta');
    assert.equal(await overflow(page), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('una foto rara (no es una imagen) o el servidor caído: la inicial, sin errores', async () => {
    const key = photoRef(ENV, 'zz');
    const body = { ok: true, semana: weekStart(Date.now()), fin: weekStart(Date.now()) + 7 * 864e5, actualizado: Date.now(), total: 2, yo: null, top: [{ puesto: 1, nombre: 'Rara', volumen: 10, foto: key }, { puesto: 2, nombre: 'Caida', volumen: 5, foto: 'x'.repeat(22) }] };
    const fulfill = (b, status = 200) => (r) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    const routes = [
      [/\/api\/ranking$/, fulfill(body)],
      [new RegExp(`/api/ranking/foto\\?f=${key}`), fulfill({ ok: true, foto: 'javascript:alert(1)' })],
      [/\/api\/ranking\/foto\?f=x{22}/, fulfill({ ok: false, code: 'unavailable' }, 503)],
    ];
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, token: memberToken(), routes });
    await page.goto(`${s.web}/socios/ranking/`);
    await page.waitForSelector('.rk-step');
    await page.waitForTimeout(1200);
    assert.equal(await page.locator('[data-rk] .rk-av img').count(), 0);
    assert.deepEqual(await page.$$eval('.rk-step .rk-av', (n) => n.map((e) => e.textContent)), ['C', 'R']);
    assert.deepEqual(errors.filter((e) => !/503/.test(e)), []);
    await ctx.close();
  });
});
