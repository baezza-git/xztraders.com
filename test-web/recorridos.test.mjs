// Recorridos completos en el navegador, como un socio de verdad: registro
// guiado, confirmar el email, entrar, el cashback de Inicio, solicitar el
// cashback, el perfil, la administración, las páginas bloqueadas sin depósito,
// la calculadora de la portada y el aviso de errores de la web.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';
import { madridDay } from '../src/estadisticas.js';

let s;
before(async () => (s = await start()));
after(async () => s?.close());
beforeEach(() => s.api.mails.splice(0));

const visibleText = (page, sel) => page.locator(sel).evaluate((n) => (n.hidden || n.closest('[hidden]') ? null : n.innerText.replace(/\s+/g, ' ').trim())).catch(() => null);

describe('sin sesión', () => {
  it('las páginas de socio llevan a /acceso/', async () => {
    const { page, ctx } = await s.newPage();
    for (const p of ['/socios/', '/socios/cashback/', '/socios/perfil/']) {
      await page.goto(s.web + p);
      await page.waitForURL(/\/acceso\/$/);
    }
    await ctx.close();
  });

  it('con la sesión caducada, también (y se borra)', async () => {
    const { createSession } = await import('../src/session.js');
    const old = createSession({ uid: 'LBA1', acc: 'x' }, 'x'.repeat(40), Date.now() - 48 * 3_600_000, 1);
    const { page, ctx } = await s.newPage({ token: old });
    await page.goto(`${s.web}/socios/`);
    await page.waitForURL(/\/acceso\/$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('xz_socio')), null);
    await ctx.close();
  });
});

describe('registro guiado (/empezar/)', () => {
  it('LBANK de principio a fin: elegir, enlace con nuestro código, datos, email, confirmar y entrar', async () => {
    const { page, ctx, errors } = await s.newPage({ device: MOBILE });
    await page.goto(`${s.web}/empezar/`);
    await page.click('[data-su-step="0"] [data-su-next]');
    // Paso 1: ningún exchange elegido, el enlace y el aviso ocultos.
    await page.waitForSelector('[data-su-step="1"]:not([hidden])');
    assert.equal(await page.locator('[data-su-join]').isVisible(), false);
    assert.deepEqual(await page.$$eval('[data-su-ex]', (b) => b.map((x) => x.getAttribute('aria-checked'))), ['false', 'false']);
    await page.click('[data-su-ex="lbank"]');
    assert.equal(await page.getAttribute('[data-su-ex="lbank"]', 'aria-checked'), 'true');
    assert.equal(await page.locator('[data-su-join]').isVisible(), true);
    assert.equal(await page.getAttribute('[data-su-join]', 'href'), 'https://www.lbank.com/ref/XZTRADERS');
    assert.match(await visibleText(page, '[data-su-step="1"] .su-need--warn'), /obligatorio abrir una nueva/i);
    await page.click('[data-su-step="1"] [data-su-next]');
    // Paso 2: UID mal escrito → no avanza.
    await page.waitForSelector('[data-su-step="2"]:not([hidden])');
    const email = `nuevo${Date.now()}@example.com`;
    await page.fill('#su-uid', 'hola');
    await page.fill('#su-email', email);
    await page.fill('#su-password', 'Clave-larga-123');
    await page.click('[data-su-step="2"] button[type="submit"]');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('[data-su-step="3"]').isVisible(), false, 'con un UID inválido no tenía que seguir');
    assert.equal(s.api.mails.length, 0);
    // UID bueno → paso 3 y llega el email.
    await page.fill('#su-uid', 'LBA000NUEVO');
    await page.click('[data-su-step="2"] button[type="submit"]');
    await page.waitForSelector('[data-su-step="3"]:not([hidden])');
    assert.equal(await page.textContent('[data-su-email]'), email);
    assert.equal(s.api.mails.length, 1);
    const link = s.api.mails[0].text.match(/https?:\/\/\S+#verificar=\S+/)[0];
    assert.ok(link.startsWith(`${s.web}/acceso/#verificar=`));
    // Confirmar el email: entra solo en su panel (pendiente de verificar el UID).
    await page.goto(link);
    await page.waitForURL(/\/socios\/$/, { timeout: 8000 });
    assert.ok(await page.evaluate(() => localStorage.getItem('xz_socio')));
    const row = await s.api.accounts.byEmail(email);
    assert.equal(row.verified, true);
    assert.equal(row.uid, 'LBA000NUEVO');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('?ex=bingx: BingX elegido, su enlace de partner y UID numérico', async () => {
    const { page, ctx } = await s.newPage({ device: DESKTOP });
    await page.goto(`${s.web}/empezar/?ex=bingx`);
    await page.waitForSelector('[data-su-step="1"]:not([hidden])');
    assert.equal(await page.getAttribute('[data-su-ex="bingx"]', 'aria-checked'), 'true');
    assert.equal(await page.getAttribute('[data-su-join]', 'href'), 'https://bingxdao.com/partner/baezza/');
    assert.doesNotMatch(await page.textContent('[data-su-step="1"]'), /copy/i);
    await ctx.close();
  });
});

describe('acceso (/acceso/)', () => {
  it('contraseña mal: avisa y no entra; bien: entra en su panel', async () => {
    const acc = await memberAccount(s.api, { uid: 'LBA000ACC' });
    const { page, ctx } = await s.newPage();
    await page.goto(`${s.web}/acceso/`);
    await page.fill('#login-email', acc.email);
    await page.fill('#login-password', 'otra-clave-mala');
    await page.click('#login-form button[type="submit"]');
    await page.waitForFunction(() => document.getElementById('login-result')?.textContent.trim().length > 0);
    assert.match(new URL(page.url()).pathname, /\/acceso\/$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('xz_socio')), null);
    await page.fill('#login-password', acc.password);
    await page.click('#login-form button[type="submit"]');
    await page.waitForURL(/\/socios\/$/, { timeout: 8000 });
    await ctx.close();
  });
});

describe('Inicio: el cashback, lo primero', () => {
  const DAY = 864e5;
  const now = Date.now();
  const start = Math.floor((now + 8 * 3600e3) / DAY) * DAY - 8 * 3600e3;
  const CB = { start: start - 3 * DAY, days: [0, 1, 2, 3].map((k) => ({ date: start - k * DAY, volume: 20000, cashback: 1.2, paid: k > 1, paidAt: start - k * DAY + DAY + 11 * 3600e3 })) };
  const open = async ({ estado, exchange = 'lbank' }) => {
    const acc = await memberAccount(s.api, { exchange });
    const routes = [
      [/\/api\/cashback/, (r) => r.fulfill({ json: exchange === 'bingx' ? { ok: false, code: 'lbank_only' } : { ok: true, cashback: { estado, ...(estado === 'aprobado' ? { desde: start - 10 * DAY } : {}), ...(estado === 'pendiente' ? { solicitado: now - 3600e3 } : {}) } } })],
      [/\/api\/me/, async (r) => {
        const u = new URL(r.request().url());
        const res = await r.fetch({ url: `http://127.0.0.1:${s.apiPort}${u.pathname}` });
        const j = await res.json();
        if (j.profile) j.profile.cashback = CB;
        await r.fulfill({ json: j });
      }],
    ];
    const p = await s.newPage({ token: memberToken({ acc: acc.id, uid: acc.uid, exchange }), routes });
    await p.page.goto(`${s.web}/socios/`);
    await p.page.waitForTimeout(1500);
    return p;
  };

  it('sin pedirlo: «Activa tu cashback» y «Activar», arriba del todo', async () => {
    const { page, ctx, errors } = await open({ estado: null });
    assert.match(await visibleText(page, '[data-hcb]'), /Activa tu cashback.*Activar/);
    assert.match(await visibleText(page, '[data-hcb]'), /10 % de la comisión/);
    // Es la primera sección después del encabezado.
    const first = await page.evaluate(() => [...document.querySelectorAll('main section.dash-sec')].find((x) => !x.hidden && x.offsetHeight > 0)?.hasAttribute('data-hcb'));
    assert.equal(first, true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('pendiente: «Solicitud enviada»', async () => {
    const { page, ctx } = await open({ estado: 'pendiente' });
    assert.match(await visibleText(page, '[data-hcb]'), /Solicitud enviada/);
    await ctx.close();
  });

  it('aprobado: Hoy, Este mes y Total con «≈», y el próximo pago', async () => {
    const { page, ctx } = await open({ estado: 'aprobado' });
    const t = await visibleText(page, '[data-hcb]');
    assert.match(t, /Hoy.*≈.*Este mes.*≈.*Total.*≈/);
    assert.match(t, /USDT/);
    assert.match(t, /Próximo pago|Lo que operes hoy/);
    await ctx.close();
  });

  it('socios de BingX: no sale (el cashback es solo de LBANK)', async () => {
    const { page, ctx } = await open({ estado: null, exchange: 'bingx' });
    assert.equal(await visibleText(page, '[data-hcb]'), null);
    await ctx.close();
  });
});

describe('cashback (/socios/cashback/)', () => {
  it('solicitar: queda «pendiente» en la base de datos y en la página', async () => {
    s.api.members.add('LBA000CBREQ');
    const acc = await memberAccount(s.api, { uid: 'LBA000CBREQ' });
    const { page, ctx, errors } = await s.newPage({ token: memberToken({ acc: acc.id, uid: 'LBA000CBREQ' }) });
    await page.goto(`${s.web}/socios/cashback/`);
    await page.waitForSelector('[data-cb-req]:not([hidden])', { timeout: 8000 });
    await page.click('[data-cb-req-btn]');
    await page.waitForFunction(async () => true);
    for (let i = 0; i < 20 && (await s.api.accounts.byId(acc.id)).cb_estado !== 'pendiente'; i++) await page.waitForTimeout(200);
    assert.equal((await s.api.accounts.byId(acc.id)).cb_estado, 'pendiente');
    await page.waitForTimeout(500);
    assert.match(await page.textContent('[data-cb-req]'), /revis|pendiente|enviada/i);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  for (const [name, device] of [['móvil', MOBILE], ['escritorio', DESKTOP]]) {
    it(`${name}: arriba, el aviso de que solo se devuelve operando futuros en LBANK (sin salirse)`, async () => {
      const acc = await memberAccount(s.api);
      const { page, ctx, errors } = await s.newPage({ device, token: memberToken({ acc: acc.id, uid: acc.uid }) });
      await page.goto(`${s.web}/socios/cashback/`);
      const notice = page.locator('[data-cb-futures]');
      await notice.waitFor({ state: 'visible', timeout: 8000 });
      assert.match(await notice.innerText(), /Solo se devuelve cuando operas en futuros en LBANK\./);
      // Discreto: letra pequeña y gris, sin recuadro ni icono, y más pequeña que el subtítulo.
      const look = await notice.evaluate((el) => {
        const c = getComputedStyle(el), lead = getComputedStyle(document.querySelector('.dash-hero .lead'));
        return { size: parseFloat(c.fontSize), lead: parseFloat(lead.fontSize), border: c.borderTopWidth, bg: c.backgroundColor, svg: el.querySelectorAll('svg').length, color: c.color, text: getComputedStyle(document.body).color };
      });
      assert.ok(look.size <= 13 && look.size < look.lead, `letra pequeña: ${look.size}px`);
      assert.equal(look.border, '0px');
      assert.equal(look.bg, 'rgba(0, 0, 0, 0)');
      assert.equal(look.svg, 0);
      assert.notEqual(look.color, look.text, 'en gris, no del color del texto normal');
      // Justo debajo del título, antes de «Hoy, en directo».
      const [n, today] = await Promise.all([notice.boundingBox(), page.locator('.cb-today').boundingBox()]);
      assert.ok(n.y < today.y);
      const vw = page.viewportSize().width;
      assert.ok(n.x >= 0 && n.x + n.width <= vw + 1, 'el aviso cabe');
      assert.equal(await overflow(page), false);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('socios de BingX: la página dice que es solo de LBANK', async () => {
    const acc = await memberAccount(s.api, { exchange: 'bingx', uid: '12345678' });
    const { page, ctx } = await s.newPage({ token: memberToken({ acc: acc.id, exchange: 'bingx', uid: '12345678' }) });
    await page.goto(`${s.web}/socios/cashback/`);
    await page.waitForSelector('.lockgate');
    assert.match(await page.textContent('main'), /LBANK/);
    await ctx.close();
  });
});

describe('páginas bloqueadas sin depósito', () => {
  for (const p of ['estrategia', 'tradingview', 'academia']) {
    it(`/socios/${p}/: candado sin depósito, abierta con depósito`, async () => {
      const acc = await memberAccount(s.api);
      const a = await s.newPage({ token: memberToken({ acc: acc.id, uid: acc.uid, deposited: false, lifetime: 0 }) });
      await a.page.goto(`${s.web}/socios/${p}/`);
      await a.page.waitForTimeout(500);
      assert.equal(await a.page.locator('.lockgate').count(), 1);
      await a.ctx.close();
      const b = await s.newPage({ token: memberToken({ acc: acc.id, uid: acc.uid }) });
      await b.page.goto(`${s.web}/socios/${p}/`);
      await b.page.waitForTimeout(500);
      assert.equal(await b.page.locator('.lockgate').count(), 0);
      await b.ctx.close();
    });
  }
});

describe('perfil (/socios/perfil/)', () => {
  it('cambiar el alias: se guarda en la cuenta', async () => {
    const acc = await memberAccount(s.api);
    const { page, ctx, errors } = await s.newPage({ token: memberToken({ acc: acc.id, uid: acc.uid }) });
    await page.goto(`${s.web}/socios/perfil/`);
    await page.waitForSelector('[data-prof-alias] input[name="alias"]');
    await page.fill('[data-prof-alias] input[name="alias"]', 'Trader7');
    await page.click('[data-prof-alias] button[type="submit"]');
    for (let i = 0; i < 20 && (await s.api.accounts.byId(acc.id)).alias !== 'Trader7'; i++) await page.waitForTimeout(200);
    assert.equal((await s.api.accounts.byId(acc.id)).alias, 'Trader7');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('administración (/socios/admin/)', () => {
  it('la cuenta master entra; un socio normal, no', async () => {
    const socio = await memberAccount(s.api);
    const master = await memberAccount(s.api, { master: true });
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP });
    await page.goto(`${s.web}/socios/admin/`);
    await page.fill('#adm-email', socio.email);
    await page.fill('#adm-pass', socio.password);
    await page.click('[data-adm-form] button[type="submit"]');
    await page.waitForSelector('[data-adm-error]:not([hidden])');
    assert.equal(await page.locator('[data-adm-content]').isVisible(), false);
    await page.fill('#adm-email', master.email);
    await page.fill('#adm-pass', master.password);
    await page.click('[data-adm-form] button[type="submit"]');
    await page.waitForSelector('[data-adm-content]:not([hidden])', { timeout: 8000 });
    for (const tab of ['revenue', 'cashback', 'uid', 'reparto', 'estadisticas']) {
      await page.click(`[data-adm-tab][href="#${tab}"]`);
      await page.waitForTimeout(300);
    }
    assert.deepEqual(errors.filter((e) => !/Failed to load|503|502/.test(e)), []);
    await ctx.close();
  });
});

describe('portada', () => {
  it('la calculadora de cashback calcula el 10 % de la comisión (0,06 % por lado)', async () => {
    const { page, ctx } = await s.newPage();
    await page.goto(`${s.web}/`);
    await page.click('[data-cb-margin="100"]');
    await page.click('[data-cb-lev="10"]');
    await page.locator('[data-cb-trades]').evaluate((r) => {
      r.value = '5';
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // 100 × 10 × 2 lados × 5 operaciones × 0,06 % × 10 % = 0,60 USDT al día (18 al mes).
    assert.match(await page.textContent('[data-cb-day]'), /0,60/);
    assert.match(await page.textContent('[data-cb-30]'), /18,00/);
    await ctx.close();
  });

  it('los botones principales llevan al registro guiado', async () => {
    const { page, ctx } = await s.newPage();
    await page.goto(`${s.web}/`);
    const hrefs = await page.$$eval('a.btn', (as) => as.map((a) => a.getAttribute('href')));
    assert.ok(hrefs.some((h) => h?.startsWith('/empezar/')));
    await ctx.close();
  });
});

describe('visitas y errores de la web llegan al servidor', () => {
  it('cuenta la visita y manda un error de JavaScript (una vez, sin repetir)', async () => {
    const day = madridDay(Date.now());
    const before = { ...(await s.api.stats.day(day)) };
    const { page, ctx } = await s.newPage({ webdriver: false });
    await page.goto(`${s.web}/`);
    await page.evaluate(() => {
      setTimeout(() => { throw new Error('Prueba del test'); });
      setTimeout(() => { throw new Error('Prueba del test'); }, 5);
    });
    await page.waitForTimeout(1200);
    const after = await s.api.stats.day(day);
    assert.equal((after['visitas:paginas'] || 0) - (before['visitas:paginas'] || 0), 1);
    assert.equal((after['errores:web'] || 0) - (before['errores:web'] || 0), 1);
    await ctx.close();
  });

  it('un navegador automático no cuenta visitas', async () => {
    const day = madridDay(Date.now());
    const before = (await s.api.stats.day(day))['visitas:paginas'] || 0;
    const { page, ctx } = await s.newPage();
    await page.goto(`${s.web}/`);
    await page.waitForTimeout(600);
    assert.equal((await s.api.stats.day(day))['visitas:paginas'] || 0, before);
    await ctx.close();
  });
});
