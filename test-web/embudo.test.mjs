// Registro guiado (/empezar/) en el navegador: lo que se apunta en cada paso
// (con el exchange elegido), los errores del formulario, los que vuelven, la
// confirmación del email y cómo sale en la administración. Cada prueba mira
// lo que ha sumado a los contadores del día en la API local.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, start } from './ayuda.mjs';
import { madridDay } from '../src/estadisticas.js';

let s;
before(async () => (s = await start()));
after(async () => s?.close());

const embudo = async () => Object.fromEntries(Object.entries(await s.api.stats.day(madridDay(Date.now()))).filter(([k]) => k.startsWith('embudo:')));
// Lo que ha sumado cada contador desde `antes` (esperando a que lleguen los avisos).
async function sumado(antes, esperado, ms = 4000) {
  let diff = {};
  for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 100))) {
    const now = await embudo();
    diff = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v - (antes[k] || 0)]).filter(([, v]) => v));
    if (esperado && Object.entries(esperado).every(([k, v]) => diff[k] === v)) break;
  }
  return diff;
}

describe('embudo en el navegador', () => {
  it('LBANK de principio a fin: cada paso con su exchange, los errores y la confirmación', async () => {
    const antes = await embudo();
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, webdriver: false });
    await page.goto(`${s.web}/empezar/`);
    await page.click('[data-su-step="0"] [data-su-next]');
    await page.waitForSelector('[data-su-step="1"]:not([hidden])');
    await page.click('[data-su-ex="lbank"]');
    await page.click('[data-su-ex="bingx"]'); // cambia de idea: cuenta el primero que eligió
    await page.click('[data-su-ex="lbank"]');
    await page.click('[data-su-step="1"] [data-su-next]'); // «Ya la abrí» sin abrir el enlace
    await page.waitForSelector('[data-su-step="2"]:not([hidden])');
    const email = `embudo${Date.now()}@example.com`;
    // UID mal → error invalid_uid; contraseña corta → error password_short.
    await page.fill('#su-uid', 'hola');
    await page.fill('#su-email', email);
    await page.fill('#su-password', 'corta');
    await page.click('[data-su-step="2"] button[type="submit"]');
    await page.fill('#su-uid', 'LBA000EMB1');
    await page.click('[data-su-step="2"] button[type="submit"]');
    await page.fill('#su-password', 'Clave-larga-123');
    await page.click('[data-su-step="2"] button[type="submit"]');
    await page.waitForSelector('[data-su-step="3"]:not([hidden])');
    // Confirma el email.
    const link = s.api.mails.at(-1).text.match(/https?:\/\/\S+#verificar=\S+/)[0];
    await page.goto(link);
    await page.waitForURL(/\/socios\/$/, { timeout: 8000 });
    const esperado = {
      'embudo:bienvenida': 1,
      'embudo:exchange': 1,
      'embudo:elige': 1,
      'embudo:elige:lbank': 1,
      'embudo:ya-tengo': 1,
      'embudo:ya-tengo:lbank': 1,
      'embudo:uid': 1,
      'embudo:uid:lbank': 1,
      'embudo:datos': 1,
      'embudo:datos:lbank': 1,
      'embudo:intento': 1, // una vez por visita, aunque pulse tres veces
      'embudo:intento:lbank': 1,
      'embudo:error:invalid_uid': 1,
      'embudo:error:password_short': 1,
      'embudo:enviado': 1,
      'embudo:enviado:lbank': 1,
      'embudo:confirmado': 1,
      'embudo:confirmado:lbank': 1,
    };
    assert.deepEqual(await sumado(antes, esperado), esperado);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('abrir el enlace del exchange cuenta «enlace» (y no «ya tengo»)', async () => {
    const antes = await embudo();
    const { page, ctx } = await s.newPage({ device: DESKTOP, webdriver: false });
    await page.goto(`${s.web}/empezar/`);
    await page.click('[data-su-step="0"] [data-su-next]');
    await page.click('[data-su-ex="bingx"]');
    // El enlace abre otra pestaña: la cerramos (no sale a internet).
    const [popup] = await Promise.all([ctx.waitForEvent('page'), page.click('[data-su-join]')]);
    await popup.close();
    await page.click('[data-su-step="1"] [data-su-next]');
    await page.waitForSelector('[data-su-step="2"]:not([hidden])');
    const d = await sumado(antes, { 'embudo:enlace:bingx': 1, 'embudo:uid:bingx': 1 });
    assert.equal(d['embudo:enlace:bingx'], 1);
    assert.equal(d['embudo:elige:bingx'], 1);
    assert.equal(d['embudo:uid:bingx'], 1);
    assert.equal(d['embudo:ya-tengo'], undefined);
    await ctx.close();
  });

  it('desde la portada con ?ex=bingx: ya ha elegido; si vuelve otro día, «vuelve»', async () => {
    const antes = await embudo();
    const { page, ctx } = await s.newPage({ webdriver: false });
    await page.goto(`${s.web}/empezar/?ex=bingx`);
    await page.waitForSelector('[data-su-step="1"]:not([hidden])');
    let d = await sumado(antes, { 'embudo:elige:bingx': 1, 'embudo:exchange:bingx': 1 });
    assert.equal(d['embudo:elige:bingx'], 1);
    assert.equal(d['embudo:exchange:bingx'], 1);
    assert.equal(d['embudo:bienvenida'], undefined); // no vio el paso de bienvenida
    assert.equal(d['embudo:vuelve'], undefined);
    // Se va a crear la cuenta en BingX y vuelve en otra pestaña (otra visita).
    await page.close();
    const page2 = await ctx.newPage();
    const antes2 = await embudo();
    await page2.goto(`${s.web}/empezar/`);
    await page2.waitForSelector('[data-su-step="1"]:not([hidden])');
    d = await sumado(antes2, { 'embudo:vuelve:bingx': 1 });
    assert.equal(d['embudo:vuelve'], 1);
    assert.equal(d['embudo:vuelve:bingx'], 1);
    assert.equal(d['embudo:elige'], undefined); // ya había elegido: no cuenta dos veces
    await ctx.close();
  });

  it('el email ya tenía cuenta: error email_taken', async () => {
    const acc = await memberAccount(s.api);
    const antes = await embudo();
    const { page, ctx } = await s.newPage({ webdriver: false });
    await page.goto(`${s.web}/empezar/?ex=lbank`);
    await page.click('[data-su-step="1"] [data-su-next]');
    await page.fill('#su-uid', 'LBA000EMB2');
    await page.fill('#su-email', acc.email);
    await page.fill('#su-password', 'Clave-larga-123');
    await page.click('[data-su-step="2"] button[type="submit"]');
    await page.waitForSelector('#su-result .notice');
    const d = await sumado(antes, { 'embudo:error:email_taken': 1 });
    assert.equal(d['embudo:error:email_taken'], 1);
    assert.equal(d['embudo:enviado'], undefined);
    await ctx.close();
  });

  it('los navegadores automáticos no cuentan', async () => {
    const antes = await embudo();
    const { page, ctx } = await s.newPage(); // navigator.webdriver = true
    await page.goto(`${s.web}/empezar/`);
    await page.click('[data-su-step="0"] [data-su-next]');
    await page.click('[data-su-ex="lbank"]');
    await page.waitForTimeout(800);
    assert.deepEqual(await sumado(antes, null, 300), {});
    await ctx.close();
  });

  it('la administración enseña qué exchange eligen y el registro al detalle', async () => {
    const master = await memberAccount(s.api, { master: true });
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP });
    await page.goto(`${s.web}/socios/admin/#estadisticas`); // «Hoy en directo» (la primera ahora es «Resumen»)
    await page.fill('#adm-email', master.email);
    await page.fill('#adm-pass', master.password);
    await page.click('[data-adm-form] button[type="submit"]');
    await page.waitForSelector('[data-adm-content]:not([hidden])', { timeout: 8000 });
    await page.waitForFunction(() => document.body.innerText.includes('Registro guiado al detalle'), null, { timeout: 8000 });
    const text = await page.evaluate(() => document.body.innerText);
    assert.match(text, /Qué exchange eligen/);
    assert.match(text, /LBANK/);
    assert.match(text, /BingX/);
    assert.match(text, /Llegaron al formulario/);
    assert.match(text, /Confirmaron el email/);
    assert.match(text, /Por qué no pudieron crear la cuenta: .*Contraseña de menos de 8 caracteres/);
    assert.match(text, /Volvieron para seguir: 1/);
    assert.deepEqual(errors.filter((e) => !/Failed to load|503|502/.test(e)), []);
    await ctx.close();
  });

  it('en el móvil, la tabla del registro al detalle cabe sin salirse', async () => {
    const master = await memberAccount(s.api, { master: true });
    const { page, ctx } = await s.newPage({ device: MOBILE });
    await page.goto(`${s.web}/socios/admin/#estadisticas`); // «Hoy en directo» (la primera ahora es «Resumen»)
    await page.fill('#adm-email', master.email);
    await page.fill('#adm-pass', master.password);
    await page.click('[data-adm-form] button[type="submit"]');
    await page.waitForSelector('.adm-st__funnel', { timeout: 8000 });
    assert.equal(await page.evaluate(() => { const w = document.querySelector('.adm-st__funnel'); return w.scrollWidth <= w.clientWidth + 1; }), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await ctx.close();
  });
});
