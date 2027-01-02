// Registros de la web (regla del dueño del 29-12-2026: todo con logs).
// - logWeb('dónde', err) (main.js): los fallos que la web captura van al
//   registro (POST /api/error, tipo «capturado»), pero no los de red ni los
//   códigos de la API, ni más de 5 por página, ni repetidos, ni desde robots.
// - logAdm (admin.js): lo mismo en la administración.
// - El fondo animado de la portada (beams.js → beams-scene.js) carga sin errores.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, start } from './ayuda.mjs';

let s;
before(async () => {
  s = await start();
});
after(async () => s?.close());

// Recoge lo que la web manda a /api/error (sin llegar al servidor).
function catcher() {
  const sent = [];
  const route = [/xztraders-socios\.netlify\.app\/api\/error/, (r) => {
    sent.push(JSON.parse(r.request().postData() || '{}'));
    return r.fulfill({ status: 204 });
  }];
  return { sent, route };
}

describe('logWeb (main.js)', () => {
  it('manda los fallos capturados; no los de red, los códigos de la API ni los repetidos', async () => {
    const c = catcher();
    const { page, ctx } = await s.newPage({ device: MOBILE, webdriver: false, routes: [c.route] });
    await page.goto(`${s.web}/`, { waitUntil: 'load' });
    await page.evaluate(() => {
      logWeb('prueba', new Error('algo raro'));
      logWeb('prueba', new Error('algo raro')); // repetido
      logWeb('red', new TypeError('Failed to fetch')); // sin conexión
      const abort = new Error('cortado');
      abort.name = 'AbortError';
      logWeb('red', abort);
      logWeb('api', new Error('no_deposit')); // código de la API
      logWeb('vacío', null);
    });
    await page.waitForTimeout(400);
    assert.deepEqual(c.sent.map((x) => [x.m, x.t, x.p]), [['prueba: algo raro', 'capturado', '/']]);
    await ctx.close();
  });

  it('la animación de cambio de página que el navegador se salta no es un fallo', async () => {
    const c = catcher();
    const { page, ctx } = await s.newPage({ device: MOBILE, webdriver: false, routes: [c.route] });
    await page.goto(`${s.web}/`, { waitUntil: 'load' });
    await page.evaluate(() => {
      Promise.reject(new DOMException('Transition was aborted because of invalid state. Viewport size changed', 'InvalidStateError'));
      Promise.reject(new DOMException('Transition was skipped', 'InvalidStateError'));
      Promise.reject(new Error('otro fallo'));
    });
    await page.waitForTimeout(400);
    assert.deepEqual(c.sent.map((x) => x.m), ['otro fallo']);
    await ctx.close();
  });

  it('como mucho 5 por página', async () => {
    const c = catcher();
    const { page, ctx } = await s.newPage({ device: DESKTOP, webdriver: false, routes: [c.route] });
    await page.goto(`${s.web}/`, { waitUntil: 'load' });
    await page.evaluate(() => {
      for (let i = 0; i < 8; i++) logWeb('prueba', new Error(`fallo ${i}`));
    });
    await page.waitForTimeout(400);
    assert.equal(c.sent.length, 5);
    await ctx.close();
  });

  it('los navegadores automáticos (robots) no mandan nada', async () => {
    const c = catcher();
    const { page, ctx } = await s.newPage({ routes: [c.route] }); // navigator.webdriver = true
    await page.goto(`${s.web}/`, { waitUntil: 'load' });
    await page.evaluate(() => logWeb('prueba', new Error('algo raro')));
    await page.waitForTimeout(300);
    assert.equal(c.sent.length, 0);
    await ctx.close();
  });

  it('un fallo de verdad al cargar algo (respuesta que no es JSON) queda registrado', async () => {
    const c = catcher();
    const acc = await memberAccount(s.api);
    // La API de ranking devuelve una página de error en vez de JSON.
    const broken = [/xztraders-socios\.netlify\.app\/api\/ranking(\?|$)/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '<html>502</html>' })];
    const { memberToken } = await import('./ayuda.mjs');
    const { page, ctx } = await s.newPage({ device: MOBILE, webdriver: false, token: memberToken({ acc: acc.id, uid: acc.uid }), routes: [broken, c.route] });
    await page.goto(`${s.web}/socios/ranking/`, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    assert.ok(c.sent.some((x) => x.t === 'capturado' && /^ranking: /.test(x.m)), JSON.stringify(c.sent));
    await ctx.close();
  });
});

describe('logAdm (admin.js)', () => {
  it('si la administración recibe algo roto al entrar, queda registrado', async () => {
    const c = catcher();
    const broken = [/xztraders-socios\.netlify\.app\/api\/admin\/login/, (r) => r.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' })];
    const { page, ctx } = await s.newPage({ device: DESKTOP, webdriver: false, routes: [broken, c.route] });
    await page.goto(`${s.web}/socios/admin/`, { waitUntil: 'load' });
    await page.fill('#adm-email', 'nadie@example.com');
    await page.fill('#adm-pass', 'Clave-larga-123');
    await page.click('[data-adm-form] button[type="submit"]');
    await page.waitForTimeout(800);
    assert.ok(c.sent.some((x) => x.t === 'capturado' && /^admin login: /.test(x.m)), JSON.stringify(c.sent));
    assert.ok(c.sent.every((x) => !/nadie@example|Clave-larga/.test(JSON.stringify(x))), 'sin email ni contraseña');
    await ctx.close();
  });
});

describe('fondo animado de la portada (beams.js y beams-scene.js)', () => {
  it('carga sin errores y pinta en el lienzo del hero', async () => {
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP });
    const loaded = [];
    page.on('response', (r) => /beams(-scene)?\.js/.test(r.url()) && loaded.push(r.url().split('/').pop()));
    await page.goto(`${s.web}/`, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    assert.ok(loaded.some((f) => f.startsWith('beams.js')), `beams.js: ${loaded}`);
    assert.ok(loaded.some((f) => f.startsWith('beams-scene.js')), `beams-scene.js: ${loaded}`);
    assert.equal(await page.locator('#beams').count(), 1);
    assert.deepEqual(errors.filter((e) => !/WebGL/i.test(e)), []);
    await ctx.close();
  });
});
