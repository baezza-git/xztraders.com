// Administración, Cashback: al pulsar «Aprobar», el servidor manda al socio el
// correo «Cashback aprobado» (lo pidió el dueño el 1-1-2027) y el panel dice si
// salió. Con la API local de verdad (los correos quedan en s.api.mails).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, overflow, start } from './ayuda.mjs';

let s;
before(async () => (s = await start()));
after(async () => s?.close());

// Un socio de LBANK con la solicitud pendiente y el dueño en la administración.
async function setup(device, { noEmail = false } = {}) {
  const socio = await memberAccount(s.api);
  await s.api.accounts.update(socio.id, { cb_estado: 'pendiente', cb_solicitado_at: new Date().toISOString(), cb_datos: { deposito: true, depositoUsdt: 150, volTotal: 20000 }, ...(noEmail ? { email: null } : {}) });
  const master = await memberAccount(s.api, { master: true });
  const p = await s.newPage({ device });
  const { page } = p;
  page.on('dialog', (d) => d.accept());
  await page.goto(`${s.web}/socios/admin/`);
  await page.fill('#adm-email', master.email);
  await page.fill('#adm-pass', master.password);
  await page.click('[data-adm-form] button[type="submit"]');
  await page.waitForSelector('[data-adm-content]:not([hidden])', { timeout: 8000 });
  await page.click('[data-adm-tab][href="#cashback"]');
  const item = page.locator('.adm-cb__item', { hasText: socio.uid });
  await item.waitFor();
  return { ...p, socio, item };
}
const cbMails = (to) => s.api.mails.filter((m) => m.to === to && /Cashback aprobado/.test(m.subject));

describe('Cashback aprobado: correo al socio', () => {
  it('al aprobar, el socio recibe el correo y el panel lo dice', async () => {
    const { page, ctx, errors, socio, item } = await setup(DESKTOP);
    await item.getByRole('button', { name: 'Aprobar' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-adm-cb-msg]').hidden);
    assert.equal(await page.textContent('[data-adm-cb-msg]'), `Aprobado. Le hemos mandado el correo a ${socio.uid}.`);
    const mails = cbMails(socio.email);
    assert.equal(mails.length, 1);
    assert.match(mails[0].subject, /es hora de operar más barato/);
    assert.match(mails[0].text, /10 % de la comisión/);
    assert.equal((await s.api.accounts.byId(socio.id)).cb_estado, 'aprobado', 'queda aprobado (y sale de «Pendientes»)');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('si el correo no sale: la aprobación queda y el panel avisa', async () => {
    const { page, ctx, errors, socio, item } = await setup(DESKTOP);
    // El envío del servidor local falla (como si Resend no respondiera).
    const push = s.api.mails.push;
    s.api.mails.push = () => {
      throw new Error('Resend: HTTP 500');
    };
    try {
      await item.getByRole('button', { name: 'Aprobar' }).click();
      await page.waitForFunction(() => !document.querySelector('[data-adm-cb-msg]').hidden);
    } finally {
      s.api.mails.push = push;
    }
    assert.equal(await page.textContent('[data-adm-cb-msg]'), `Aprobado, pero el correo a ${socio.uid} no ha salido (queda en el registro).`);
    assert.equal((await s.api.accounts.byId(socio.id)).cb_estado, 'aprobado');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('un socio sin email: se aprueba y el panel dice que no se mandó', async () => {
    const { page, ctx, errors, socio, item } = await setup(DESKTOP, { noEmail: true });
    await item.getByRole('button', { name: 'Aprobar' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-adm-cb-msg]').hidden);
    assert.equal(await page.textContent('[data-adm-cb-msg]'), `Aprobado. ${socio.uid} no tiene email: no se ha mandado correo.`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('rechazar no manda correo ni muestra el aviso', async () => {
    const { page, ctx, errors, socio, item } = await setup(DESKTOP);
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/admin/cashback') && r.request().method() === 'POST');
    await item.getByRole('button', { name: 'Rechazar' }).click();
    assert.equal((await (await saved).json()).correo, undefined);
    await page.waitForTimeout(200);
    assert.equal((await s.api.accounts.byId(socio.id)).cb_estado, 'rechazado');
    assert.equal(await page.$eval('[data-adm-cb-msg]', (m) => m.hidden), true);
    assert.equal(cbMails(socio.email).length, 0);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('móvil: el aviso se lee entero, sin salirse', async () => {
    const { page, ctx, errors, socio, item } = await setup(MOBILE);
    await item.getByRole('button', { name: 'Aprobar' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-adm-cb-msg]').hidden);
    assert.match(await page.textContent('[data-adm-cb-msg]'), new RegExp(`correo a ${socio.uid}`));
    assert.equal(await overflow(page), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
