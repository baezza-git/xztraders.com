// La hora del pago del cashback en el navegador: LBANK paga a las 10:02 de
// China (02:02 UTC), que en España son las 3:02 en invierno y las 4:02 en
// verano. La portada (con el reloj fijado en invierno y en verano), la página
// de cashback y la tarjeta de Inicio. Nunca «4:00».
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, start } from './ayuda.mjs';

let s;
before(async () => (s = await start()));
after(async () => s?.close());

const DAY = 864e5;
// La hora del pago de hoy en España, como la calcula la web (para las páginas de socio, con el reloj real).
const payClock = (now = Date.now()) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: 'numeric', minute: '2-digit' }).format(Math.floor(now / DAY) * DAY + 122 * 60_000);
const horas = (page) => page.$$eval('[data-cb-hora]', (els) => els.map((e) => e.textContent));

describe('hora del pago del cashback', () => {
  for (const [época, fecha, hora] of [
    ['invierno', '2027-01-15T12:00:00Z', '3:02'],
    ['verano', '2027-07-15T12:00:00Z', '4:02'],
    ['el día del cambio de hora de primavera', '2027-03-28T12:00:00Z', '4:02'],
    ['el día del cambio de hora de otoño', '2027-10-31T12:00:00Z', '3:02'],
  ]) {
    it(`portada en ${época}: «a las ${hora}»`, async () => {
      const { page, ctx, errors } = await s.newPage({ device: MOBILE });
      await page.clock.setFixedTime(new Date(fecha));
      await page.goto(`${s.web}/`);
      await page.waitForFunction((h) => [...document.querySelectorAll('[data-cb-hora]')].every((e) => e.textContent === h), hora);
      const list = await horas(page);
      assert.ok(list.length >= 2);
      assert.deepEqual([...new Set(list)], [hora]);
      const text = await page.textContent('body');
      assert.match(text, new RegExp(`Cada día a las ${hora}`));
      assert.doesNotMatch(text, /4:00/);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('página de cashback: el subtítulo y los textos con la hora de LBANK', async () => {
    const acc = await memberAccount(s.api);
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token: memberToken({ acc: acc.id, uid: acc.uid }) });
    await page.goto(`${s.web}/socios/cashback/`);
    const hora = payClock();
    assert.match(hora, /^[34]:02$/);
    await page.waitForFunction((h) => [...document.querySelectorAll('[data-cb-hora]')].every((e) => e.textContent === h), hora);
    assert.ok((await horas(page)).length >= 3);
    const text = await page.textContent('body');
    assert.match(text, new RegExp(`pagado cada día a las ${hora}`));
    assert.match(text, new RegExp(`Cada día se paga al día siguiente a las ${hora}`));
    assert.doesNotMatch(text, /4:00/);
    // Sin huecos raros alrededor de la hora (la lista es flex): «a las 3:02, automático» seguido.
    const li = page.locator('li', { has: page.locator('[data-cb-hora]') }).first();
    const gap = { text: (await li.textContent()).replace(/\s+/g, ' ').trim() };
    assert.match(gap.text, new RegExp(`Cada día a las ${hora}, automático`));
    assert.equal(await li.evaluate((n) => [...n.childNodes].filter((c) => c.nodeType === 3 && c.textContent.trim()).length), 0, 'el texto va dentro de un <span>, no suelto en el flex');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('Inicio con el cashback aprobado: «Lo que operes hoy lo cobras … a las 3:02/4:02»', async () => {
    const now = Date.now();
    const start0 = Math.floor((now + 8 * 3600e3) / DAY) * DAY - 8 * 3600e3;
    // Todo pagado: sale cuándo se cobra lo de hoy (cierre del día de LBANK + 10 h 2 min).
    const CB = { start: start0 - 5 * DAY, days: [2, 3].map((k) => ({ date: start0 - k * DAY, volume: 20000, cashback: 1.2, paid: true, paidAt: start0 - k * DAY + DAY + 602 * 60_000 })) };
    const acc = await memberAccount(s.api);
    const routes = [
      [/\/api\/cashback/, (r) => r.fulfill({ json: { ok: true, cashback: { estado: 'aprobado', desde: start0 - 10 * DAY } } })],
      [/\/api\/me/, async (r) => {
        const u = new URL(r.request().url());
        const j = await (await r.fetch({ url: `http://127.0.0.1:${s.apiPort}${u.pathname}` })).json();
        if (j.profile) j.profile.cashback = CB;
        await r.fulfill({ json: j });
      }],
    ];
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, token: memberToken({ acc: acc.id, uid: acc.uid }), routes });
    await page.goto(`${s.web}/socios/`);
    await page.waitForFunction(() => /Lo que operes hoy/.test(document.querySelector('[data-hcb-note]')?.textContent || ''), null, { timeout: 8000 });
    const note = await page.textContent('[data-hcb-note]');
    const payAt = start0 + DAY + 602 * 60_000; // 10:02 de China del día siguiente
    assert.match(note, new RegExp(`a las ${payClock(payAt)}\\.`));
    assert.doesNotMatch(note, /4:00/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
