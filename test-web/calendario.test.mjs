// Calendario económico (/socios/calendario/): el widget de Investing a veces
// no carga (lo dijo el dueño el 29-12-2026). Si no termina de cargar en 15 s,
// se reintenta (3 intentos, cada uno con dirección nueva); si sigue sin
// cargar, pasa solo a la «Lista rápida» (nuestro servidor), lo dice y queda en
// el registro. «↻ Recargar» y las pestañas, en móvil, 320 px y escritorio.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';

let s;
let acc;
before(async () => {
  s = await start();
  acc = await memberAccount(s.api);
});
after(async () => s?.close());

const NOW = Date.now();
const LIST = {
  ok: true,
  calendario: {
    actualizado: NOW - 60_000,
    vieja: false,
    items: [
      { t: NOW - 3 * 3_600_000, titulo: 'Confianza del consumidor', en: 'CB Consumer Confidence', prevision: '93.0', anterior: '92.9' },
      { t: NOW + 2 * 3_600_000, titulo: 'Peticiones de subsidio por desempleo', en: 'Unemployment Claims', prevision: '225K', anterior: '219K' },
      { t: NOW + 26 * 3_600_000, titulo: '<b>Nóminas</b> no agrícolas', prevision: null, anterior: '119K' },
    ],
  },
};

// Investing: 'ok' (página que carga), 'cuelga' (nunca termina) o un contador de intentos.
function investing(mode) {
  const asked = [];
  const route = [/sslecal2\.investing\.com/, async (r) => {
    asked.push(r.request().url());
    if (mode === 'cuelga') return; // ni responde ni corta: como cuando Investing se queda colgado
    return r.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>calendario</body></html>' });
  }];
  return { asked, route };
}
const listRoute = (body = LIST, seen = []) => [/xztraders-socios\.netlify\.app\/api\/mercado\/calendario/, (r) => {
  seen.push(r.request().url());
  return typeof body === 'number' ? r.fulfill({ status: body, body: '{"ok":false,"code":"unavailable"}', contentType: 'application/json' }) : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
}];

async function open({ device = MOBILE, mode = 'ok', list = LIST, webdriver = true, extra = [], clock = false } = {}) {
  const inv = investing(mode);
  const seen = [];
  const p = await s.newPage({ device, webdriver, token: memberToken({ acc: acc.id, uid: acc.uid }), routes: [inv.route, listRoute(list, seen), ...extra] });
  if (clock) await p.page.clock.install();
  await p.page.goto(`${s.web}/socios/calendario/`, { waitUntil: 'domcontentloaded' });
  return { ...p, inv, seen };
}

describe('calendario: Investing carga', () => {
  it('sale el widget al primer intento, sin aviso y con la ayuda «¿No se ve?»', async () => {
    const { page, ctx, errors, inv } = await open({ device: DESKTOP });
    await page.waitForSelector('[data-ecal] iframe.ecal__frame');
    await page.waitForTimeout(500);
    assert.equal(inv.asked.length, 1);
    assert.match(inv.asked[0], /importance=3/);
    assert.match(inv.asked[0], /countries=5/);
    assert.equal(await page.isHidden('[data-ecal-note]'), true);
    assert.equal(await page.isVisible('[data-ecal-help]'), true);
    assert.equal(await page.getAttribute('[data-ecal-tab="investing"]', 'aria-pressed'), 'true');
    assert.equal(await page.isHidden('[data-ecal-list]'), true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('calendario: Investing no carga', () => {
  it('reintenta (3 intentos, dirección nueva cada vez), pasa a la lista, lo dice y lo registra', async () => {
    const sent = [];
    const errorRoute = [/xztraders-socios\.netlify\.app\/api\/error/, (r) => (sent.push(JSON.parse(r.request().postData() || '{}')), r.fulfill({ status: 204 }))];
    const { page, ctx, inv, seen } = await open({ mode: 'cuelga', webdriver: false, extra: [errorRoute], clock: true });
    await page.waitForSelector('[data-ecal] iframe');
    await page.clock.runFor(15_500);
    await page.waitForTimeout(200);
    await page.clock.runFor(15_500);
    await page.waitForTimeout(200);
    assert.equal(await page.isHidden('[data-ecal-list]'), true, 'aún intentando');
    await page.clock.runFor(15_500);
    await page.waitForSelector('[data-ecal-list]:not([hidden]) .ecal-ev');
    assert.equal(inv.asked.length, 3);
    assert.equal(new Set(inv.asked).size, 3, 'cada intento, una dirección distinta');
    assert.match(await page.textContent('[data-ecal-note]'), /no ha cargado.*lista rápida.*Recargar/);
    assert.equal(await page.getAttribute('[data-ecal-tab="lista"]', 'aria-pressed'), 'true');
    assert.equal(seen.length, 1);
    await page.waitForTimeout(300);
    assert.ok(sent.some((x) => x.t === 'capturado' && /^calendario: Investing no carga tras 3 intentos/.test(x.m)), JSON.stringify(sent));
    // Volver a «Investing»: otra tanda de intentos.
    await page.click('[data-ecal-tab="investing"]');
    await page.waitForTimeout(200);
    assert.equal(inv.asked.length, 4);
    assert.equal(await page.isHidden('[data-ecal-note]'), true);
    await ctx.close();
  });

  it('«↻ Recargar» vuelve a pedir Investing (o la lista, si es lo que se ve)', async () => {
    const { page, ctx, inv, seen } = await open();
    await page.waitForSelector('[data-ecal] iframe');
    await page.click('[data-ecal-retry]');
    await page.waitForTimeout(300);
    assert.equal(inv.asked.length, 2);
    await page.click('[data-ecal-tab="lista"]');
    await page.waitForSelector('.ecal-ev');
    await page.click('[data-ecal-retry]');
    await page.waitForTimeout(400);
    assert.equal(seen.length, 2, 'la lista, pedida otra vez sin caché');
    assert.equal(inv.asked.length, 2, 'Investing no');
    await ctx.close();
  });
});

describe('calendario: lo que elige el socio', () => {
  it('si elige la lista, la próxima vez sale la lista (sin pedir Investing hasta que lo toque)', async () => {
    const { page, ctx, inv } = await open();
    await page.waitForSelector('[data-ecal] iframe');
    await page.click('[data-ecal-tab="lista"]');
    await page.waitForSelector('.ecal-ev');
    assert.equal(await page.evaluate(() => localStorage.getItem('xz_cal_vista')), 'lista');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ecal-list]:not([hidden]) .ecal-ev');
    assert.equal(inv.asked.length, 1, 'tras recargar, Investing no se pide');
    assert.equal(await page.getAttribute('[data-ecal-tab="lista"]', 'aria-pressed'), 'true');
    await page.click('[data-ecal-tab="investing"]');
    await page.waitForSelector('[data-ecal] iframe');
    assert.equal(inv.asked.length, 2);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ecal] iframe');
    assert.equal(await page.isHidden('[data-ecal-list]'), true, 'vuelve a Investing');
    await ctx.close();
  });

  it('la vuelta automática a la lista no se queda elegida', async () => {
    const { page, ctx } = await open({ mode: 'cuelga', clock: true });
    await page.waitForSelector('[data-ecal] iframe');
    for (let i = 0; i < 3; i++) {
      await page.clock.runFor(15_500);
      await page.waitForTimeout(200);
    }
    await page.waitForSelector('.ecal-ev');
    assert.equal(await page.evaluate(() => localStorage.getItem('xz_cal_vista')), null);
    await ctx.close();
  });

  it('Investing bloquea (responde con error): la ayuda dice qué hacer', async () => {
    const block = [/sslecal2\.investing\.com/, (r) => r.fulfill({ status: 403, contentType: 'text/plain', body: '403' })];
    const { page, ctx } = await open({ extra: [block] });
    await page.waitForSelector('[data-ecal] iframe');
    assert.match(await page.textContent('[data-ecal-help]'), /Lista rápida.*se queda elegida/);
    assert.equal(await page.isVisible('[data-ecal-help]'), true);
    await ctx.close();
  });
});

describe('calendario: la lista rápida', () => {
  it('por días en hora de Madrid, la próxima marcada, las pasadas en gris, sin HTML', async () => {
    const { page, ctx, errors } = await open({ device: DESKTOP });
    await page.click('[data-ecal-tab="lista"]');
    await page.waitForSelector('.ecal-ev');
    assert.equal(await page.locator('.ecal-ev').count(), 3);
    assert.equal(await page.locator('.ecal-ev.is-past').count(), 1);
    assert.equal(await page.locator('.ecal-ev.is-next').count(), 1);
    assert.match(await page.textContent('.ecal-ev.is-next'), /Próxima.*Previsión: 225K.*Anterior: 219K/);
    assert.equal(await page.getAttribute('.ecal-ev.is-next .ecal-ev__title', 'title'), 'Unemployment Claims');
    assert.ok((await page.locator('.ecal-day__title').count()) >= 1);
    assert.match(await page.textContent('[data-ecal-list]'), /<b>Nóminas<\/b> no agrícolas/, 'como texto');
    assert.match(await page.textContent('[data-ecal-list]'), /Previsión: —/);
    assert.equal(await page.isHidden('[data-ecal]'), true);
    assert.equal(await page.isHidden('[data-ecal-help]'), true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('semana vacía, lista vieja y servidor caído', async () => {
    let p = await open({ list: { ok: true, calendario: { items: [], actualizado: NOW, vieja: false } } });
    await p.page.click('[data-ecal-tab="lista"]');
    await p.page.waitForSelector('text=no hay noticias de importancia alta');
    await p.ctx.close();
    p = await open({ list: { ok: true, calendario: { ...LIST.calendario, vieja: true } } });
    await p.page.click('[data-ecal-tab="lista"]');
    await p.page.waitForSelector('text=ahora no se ha podido actualizar');
    await p.ctx.close();
    p = await open({ list: 503 });
    await p.page.click('[data-ecal-tab="lista"]');
    await p.page.waitForSelector('text=No hemos podido cargar la lista', { timeout: 15_000 });
    await p.ctx.close();
  });

  for (const [name, device] of [['móvil', MOBILE], ['320 px', { ...MOBILE, viewport: { width: 320, height: 640 } }], ['escritorio', DESKTOP]]) {
    it(`cabe sin salirse en ${name}`, async () => {
      const { page, ctx } = await open({ device });
      await page.waitForSelector('[data-ecal] iframe');
      assert.equal(await overflow(page), false);
      await page.click('[data-ecal-tab="lista"]');
      await page.waitForSelector('.ecal-ev');
      assert.equal(await overflow(page), false);
      await ctx.close();
    });
  }
});
