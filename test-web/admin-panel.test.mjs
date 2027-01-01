// Administración: «Resumen» y «Socios» por día, semana o mes (lo pidió el
// dueño el 29-12-2026: «la máxima información posible, bien organizada»).
// Con socios de prueba y el historial del ranking (volumen por días) en el
// almacén de la API local: cifras, periodo (Día/Semana/Mes, ‹ ›, Hoy, fecha),
// filtros, búsqueda, orden, el Excel, el móvil y si el servidor falla.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { DESKTOP, MOBILE, memberAccount, overflow, start } from './ayuda.mjs';
import { RANKING, weekStart } from '../src/ranking.js';
import { dayStart } from '../src/history.js';
import { resetState } from '../src/handler.js';

let s, master;
const DAY = 86_400_000;
before(async () => {
  s = await start();
  master = await memberAccount(s.api, { master: true });
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const add = (row) => s.api.accounts.insert({ pass_hash: 'x', exchange: 'lbank', verified: true, ...row });
  const ballena = await add({ email: 'ballena@ejemplo.com', uid: 'LBA0BALLENA', alias: 'Ballena', mail_stage: 'activo', created_at: iso(now - 50 * DAY), last_login: iso(now - 3_600_000) });
  const toro = await add({ email: 'toro@ejemplo.com', uid: 'LBA0TORO', alias: 'Toro', telegram: '@toro_trader', mail_stage: 'activo', created_at: iso(now - 20 * DAY), cb_estado: 'pendiente' });
  await add({ email: 'sindeposito@ejemplo.com', uid: 'LBA0SINDEP', mail_stage: 'deposito', created_at: iso(now - 300_000) });
  await add({ email: 'deposito@ejemplo.com', uid: 'LBA0DEPO', alias: 'Nuevo', mail_stage: 'operar', created_at: iso(now - 4 * DAY) });
  await add({ email: 'uidmal@ejemplo.com', uid: 'LBA0UIDMAL', mail_stage: 'uid', created_at: iso(now - 9 * DAY) });
  await add({ email: 'bingx@ejemplo.com', uid: '87654321', exchange: 'bingx', mail_stage: 'operar', created_at: iso(now - 6 * DAY) });
  await add({ email: '=formula@ejemplo.com', uid: 'LBA0SINCONF', verified: false, created_at: iso(now - 120_000) });
  // Ranking: semana en curso y el historial por días (hasta ayer).
  const week = weekStart(now);
  const today = dayStart(now);
  await s.api.store.set(RANKING.key, { semana: week, actualizado: now - 600_000, filas: [{ id: ballena.id, uid: 'LBA0BALLENA', volumen: 90_000 }, { id: toro.id, uid: 'LBA0TORO', volumen: 0 }], vida: { LBA0BALLENA: { total: 1_250_000 }, LBA0TORO: { total: 40_000 } } });
  await s.api.store.set('v1/rk/LBA0BALLENA', { days: { [today - 40 * DAY]: 1_000_000 } });
  await s.api.store.set('v1/rk/LBA0TORO', { days: { [today - 2 * DAY]: 40_000 } });
  // BingX: su historial de volumen (lo pone al día la tarea de cada hora).
  await s.api.store.set('v1/bingx/bx:87654321', { days: { [today - 3 * DAY]: 25_000, [today]: 5_000 } });
});
after(async () => s?.close());

async function open(device = DESKTOP, routes = []) {
  resetState();
  const p = await s.newPage({ device, routes });
  await p.page.goto(`${s.web}/socios/admin/`);
  await p.page.fill('#adm-email', master.email);
  await p.page.fill('#adm-pass', master.password);
  await p.page.click('[data-adm-form] button[type="submit"]');
  await p.page.waitForSelector('[data-adm-content]:not([hidden])', { timeout: 8000 });
  return p;
}
const kpi = (page, card, label) =>
  page.evaluate(
    ([c, l]) => {
      const box = [...document.querySelectorAll('#resumen .adm-st__card')].find((x) => x.querySelector('.adm-st__h').textContent.startsWith(c));
      const k = [...(box?.querySelectorAll('.adm-st__kpi') || [])].find((x) => x.querySelector('.adm-st__label').textContent === l);
      return k ? k.querySelector('.adm-st__value').textContent : null;
    },
    [card, label],
  );

describe('Administración: Resumen', () => {
  it('se abre primero, con el menú ordenado y las cifras de ahora', async () => {
    const { page, ctx, errors } = await open();
    await page.waitForSelector('#resumen:not([hidden]) .adm-st__card');
    assert.deepEqual(await page.$$eval('.adm-side__group', (g) => g.map((x) => x.textContent)), ['Tu negocio', 'Dinero', 'Herramientas']);
    assert.equal(await page.getAttribute('[data-adm-tab][href="#resumen"]', 'aria-current'), 'page');
    assert.equal(await kpi(page, 'Socios ahora', 'Registrados en la web'), '7');
    assert.equal(await kpi(page, 'Socios ahora', 'Con depósito'), '4');
    assert.equal(await kpi(page, 'Socios ahora', 'Sin depósito'), '2');
    assert.equal(await kpi(page, 'Socios ahora', 'Operan'), '2');
    assert.equal(await kpi(page, 'Socios ahora', 'UID sin validar'), '1');
    assert.equal(await kpi(page, 'Socios ahora', 'Vol. Trading total'), '1.320.000', 'LBANK y BingX');
    assert.equal(await page.textContent('[data-adm-side-socios]'), '7');
    // Hoy: dos cuentas nuevas y el volumen de hoy (lo de la semana que falta en el historial).
    assert.equal(await kpi(page, 'Hoy', 'Cuentas nuevas'), '2');
    assert.equal(await kpi(page, 'Hoy', 'Vol. Trading'), '95.000', 'LBANK 90.000 + BingX 5000');
    assert.match(await page.locator('#resumen').textContent(), /Más volumen hoy.*Ballena.*90\.000 · Plata V/);
    assert.match(await page.locator('#resumen').textContent(), /Sin depósito \(2\)/);
    assert.match(await page.locator('#resumen').textContent(), /Embudo de socios.*Cuenta creada7.*Email confirmado6 · 86 %/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('periodo: Semana y Mes, ‹ anterior, Hoy y una fecha (pide al servidor lo que toca)', async () => {
    const asked = [];
    const { page, ctx } = await open(DESKTOP);
    page.on('request', (r) => r.url().includes('/api/admin/panel') && asked.push(new URL(r.url()).search));
    await page.waitForSelector('#resumen [data-adm-pn-name]');
    assert.equal(await page.textContent('#resumen [data-adm-pn-name]'), 'Hoy');
    assert.equal(await page.isDisabled('#resumen [data-adm-pn="next"]'), true, 'no hay mañana');
    await page.click('#resumen [data-adm-pn-view="semana"]');
    await page.waitForFunction(() => document.querySelector('#resumen [data-adm-pn-name]').textContent === 'Esta semana');
    await page.click('#resumen [data-adm-pn-view="mes"]');
    await page.waitForFunction(() => document.querySelector('#resumen [data-adm-pn-name]').textContent.startsWith('Este mes'));
    await page.click('#resumen [data-adm-pn="prev"]');
    await page.waitForFunction(() => !document.querySelector('#resumen [data-adm-pn-name]').textContent.startsWith('Este mes'));
    // El gráfico día a día, en el mes anterior (entero): el día 1, «Este mes» solo tiene un día.
    assert.ok(await page.locator('#resumen .adm-st__chart').count(), 'gráfico día a día');
    assert.equal(await page.isDisabled('#resumen [data-adm-pn="hoy"]'), false);
    await page.click('#resumen [data-adm-pn="hoy"]');
    await page.waitForFunction(() => document.querySelector('#resumen [data-adm-pn-name]').textContent.startsWith('Este mes'));
    await page.click('#resumen [data-adm-pn-view="dia"]');
    const ayer = new Date(Date.now() - DAY).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    await page.fill('#resumen [data-adm-pn-date]', ayer);
    await page.waitForFunction(() => document.querySelector('#resumen [data-adm-pn-name]').textContent === 'Ayer');
    assert.ok(asked.some((q) => q.includes('vista=semana')) && asked.some((q) => q.includes('vista=mes')) && asked.some((q) => q.includes(`fecha=${ayer}`)));
    await ctx.close();
  });

  it('cambiar de periodo mientras aún carga: no se pierde el clic', async () => {
    const slow = [/\/api\/admin\/panel/, async (r) => {
      await new Promise((ok) => setTimeout(ok, 900));
      return r.fallback();
    }];
    const { page, ctx, errors } = await open(DESKTOP, [slow]);
    await page.waitForSelector('#resumen .adm-st__card');
    // «Semana» y, sin esperar a que llegue, una fecha: gana lo último.
    await page.click('#resumen [data-adm-pn-view="semana"]');
    const ayer = new Date(Date.now() - DAY).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    await page.fill('#resumen [data-adm-pn-date]', ayer);
    await page.waitForFunction(() => document.querySelector('#resumen [data-adm-pn-name]').textContent !== 'Hoy', null, { timeout: 8000 });
    await page.waitForTimeout(2500);
    assert.equal(await page.getAttribute('#resumen [data-adm-pn-view="semana"]', 'aria-pressed'), 'true');
    assert.equal(await page.inputValue('#resumen [data-adm-pn-date]'), ayer);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('el servidor falla: aviso, sin romperse', async () => {
    const { page, ctx, errors } = await open(DESKTOP, [[/\/api\/admin\/panel/, (r) => r.fulfill({ status: 502, json: { ok: false, code: 'unavailable' } })]]);
    await page.waitForSelector('#resumen [data-adm-pn-msg]:not([hidden])');
    assert.match(await page.textContent('#resumen [data-adm-pn-msg]'), /El servidor no responde/);
    assert.deepEqual(errors.filter((e) => !/502|Failed to load/.test(e)), []);
    await ctx.close();
  });
});

describe('Administración: Socios', () => {
  it('tabla con todos; filtros con su número, búsqueda y orden', async () => {
    const { page, ctx, errors } = await open();
    await page.click('[data-adm-tab][href="#socios"]');
    await page.waitForSelector('#socios .adm-so__table tbody tr');
    const names = () => page.$$eval('#socios tbody .adm-so__first strong', (n) => n.map((x) => x.textContent));
    assert.equal((await names())[0], 'Ballena', 'más volumen primero');
    assert.equal(await page.textContent('[data-adm-so-filter="todos"] b'), '7');
    assert.equal(await page.textContent('[data-adm-so-filter="sin_deposito"] b'), '2');
    await page.click('[data-adm-so-filter="sin_deposito"]');
    assert.deepEqual((await names()).sort(), ['sindeposito@ejemplo.com', 'uidmal@ejemplo.com'], 'sin alias: el email');
    await page.click('[data-adm-so-filter="sin_confirmar"]');
    assert.match(await page.textContent('#socios tbody'), /Sin confirmar email/);
    await page.click('[data-adm-so-filter="todos"]');
    await page.fill('[data-adm-so-q]', 'toro');
    assert.deepEqual(await names(), ['Toro']);
    const row = await page.$$eval('#socios tbody tr td', (c) => Object.fromEntries(c.map((td) => [td.dataset.label, td.textContent])));
    assert.equal(row.Depósito, 'Sí');
    assert.equal(row['Vol. total'], '40.000');
    assert.equal(row.Rango, 'Hierro III');
    assert.equal(row.Cashback, 'Pendiente');
    // Telegram (opcional, solo lo ve el dueño): enlace para escribirle; también se busca por él.
    assert.equal(await page.textContent('#socios tbody .adm-so__tg'), '@toro_trader');
    assert.equal(await page.getAttribute('#socios tbody .adm-so__tg', 'href'), 'https://t.me/toro_trader');
    assert.equal(await page.getAttribute('#socios tbody .adm-so__tg', 'rel'), 'noopener');
    await page.fill('[data-adm-so-q]', '@toro_');
    assert.deepEqual(await names(), ['Toro']);
    await page.fill('[data-adm-so-q]', 'ballena');
    assert.equal(await page.locator('#socios tbody .adm-so__tg').count(), 0, 'sin Telegram, nada');
    await page.fill('[data-adm-so-q]', '87654321');
    assert.equal(await page.textContent('#socios tbody td[data-label="UID"]'), '87654321BingX');
    assert.equal(await page.textContent('#socios tbody td[data-label="Vol. total"]'), '30.000', 'BingX también');
    assert.equal(await page.textContent('#socios tbody td[data-label="Vol. hoy"]'), '5000');
    assert.equal(await page.textContent('#socios tbody td[data-label="Rango"]'), 'Hierro IV');
    await page.fill('[data-adm-so-q]', 'nadie-asi');
    assert.equal(await page.textContent('[data-adm-so-out]'), 'Ningún socio con este filtro.');
    await page.fill('[data-adm-so-q]', '');
    await page.selectOption('[data-adm-so-sort]', 'alta');
    assert.equal((await names())[0], '=formula@ejemplo.com');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('desde el Resumen, «Ver en Socios» abre el filtro', async () => {
    const { page, ctx } = await open();
    await page.waitForSelector('#resumen .adm-pn__more');
    await page.click('#resumen .adm-st__card:has-text("Sin depósito") .adm-pn__more');
    await page.waitForSelector('#socios:not([hidden]) .adm-so__table');
    assert.equal(await page.getAttribute('[data-adm-so-filter="sin_deposito"]', 'aria-pressed'), 'true');
    await ctx.close();
  });

  it('«Descargar Excel»: CSV con «;», acentos y sin fórmulas', async () => {
    const { page, ctx } = await open();
    await page.click('[data-adm-tab][href="#socios"]');
    await page.waitForSelector('#socios .adm-so__table');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-adm-so-csv]')]);
    assert.match(download.suggestedFilename(), /^socios-dia-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = readFileSync(await download.path(), 'utf8');
    assert.ok(text.startsWith('\ufeff"Alias";"Email";"Telegram";"UID";"Exchange";"Alta";"Email confirmado";"Estado";"Depósito";"Vol. Trading ('));
    assert.equal(text.trim().split('\r\n').length, 8, 'cabecera + 7 socios');
    assert.match(text, /"Ballena";"ballena@ejemplo.com";"";"LBA0BALLENA";"LBANK";"\d{4}-\d{2}-\d{2}";"Sí";"Opera";"Sí";"90000";"1250000";"Plata V"/);
    assert.match(text, /"Toro";"toro@ejemplo.com";"https:\/\/t\.me\/toro_trader";"LBA0TORO";/);
    assert.ok(text.includes(`"'=formula@ejemplo.com"`), 'lo que empieza por = no es una fórmula');
    assert.ok(!text.includes(master.email), 'sin la cuenta master');
    await ctx.close();
  });

  for (const [name, device] of [['móvil', MOBILE], ['320 px', { ...MOBILE, viewport: { width: 320, height: 640 } }]]) {
    it(`${name}: cada socio es una tarjeta; nada se sale`, async () => {
      const { page, ctx, errors } = await open(device);
      await page.waitForSelector('#resumen .adm-st__card');
      assert.equal(await overflow(page), false, 'Resumen');
      await page.click('[data-adm-tab][href="#socios"]').catch(async () => {
        await page.evaluate(() => (location.hash = '#socios'));
      });
      await page.waitForSelector('#socios .adm-so__table tbody tr');
      assert.equal(await page.$eval('#socios thead', (t) => getComputedStyle(t).display), 'none');
      assert.equal(await page.$eval('#socios tbody tr', (r) => getComputedStyle(r).display), 'grid');
      assert.equal(await overflow(page), false, 'Socios');
      const cut = await page.$$eval('#socios tbody td', (cells) => cells.filter((td) => td.scrollWidth > td.clientWidth + 1).map((td) => td.dataset.label + ': ' + td.textContent));
      assert.deepEqual(cut, [], 'nada cortado (ni «Depositó, sin operar»)');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
  // «Correos de prueba» (Herramientas): un ejemplo de cada correo de rescate a tu email.
  it('Correos de prueba: pide los que eliges y dice el resultado; sin tu email en Netlify, lo avisa', async () => {
    let sent = null;
    const ok = [/\/api\/admin\/correos-prueba/, async (r) => {
      sent = r.request().postDataJSON();
      await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ok: true, enviados: 24 }) });
    }];
    let { page, ctx, errors } = await open(MOBILE, [ok]);
    await page.goto(`${s.web}/socios/admin/#correos`);
    await page.waitForSelector('#correos [data-adm-mail]');
    assert.equal(await page.locator('.adm-side a[href="#correos"], a[href="#correos"]').first().textContent(), 'Correos de prueba');
    await page.selectOption('#correos select[name="todos"]', '1');
    await page.selectOption('#correos select[name="exchange"]', 'bingx');
    await page.click('#correos button[type="submit"]');
    await page.waitForFunction(() => /Listo: 24 correos/.test(document.querySelector('[data-adm-mail-msg]').textContent));
    assert.deepEqual(sent, { todos: true, exchange: 'bingx' });
    assert.equal(await overflow(page), false);
    assert.deepEqual(errors, []);
    await ctx.close();
    // Con el servidor de verdad (la API local no tiene REPORT_TO): el aviso.
    ({ page, ctx } = await open(DESKTOP));
    await page.goto(`${s.web}/socios/admin/#correos`);
    await page.click('#correos button[type="submit"]');
    await page.waitForFunction(() => /Falta tu email/.test(document.querySelector('[data-adm-mail-msg]').textContent));
    await ctx.close();
  });
});
