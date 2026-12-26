// Gráficos con velas (Volume Profile, Fibonacci, EMA 200) en el navegador:
// cada moneda carga sus velas (no solo BTC), primero de nuestro servidor
// (/api/mercado/velas) y, si falla, directamente de OKX; si fallan los dos,
// el aviso con la moneda, nada de la moneda anterior y el aviso al servidor.
// Sin internet: el servidor y OKX son falsos, con precios distintos por moneda.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, memberToken, overflow, start } from './ayuda.mjs';
import { madridDay } from '../src/estadisticas.js';

let s;
let token;
before(async () => {
  s = await start();
  const acc = await memberAccount(s.api);
  token = memberToken({ acc: acc.id, uid: acc.uid });
});
after(async () => s?.close());

const BASE = { BTC: 49000, ETH: 1500, SOL: 60, XRP: 0.5, DOGE: 0.08, BNB: 600, ADA: 0.4 };
const base = (coin) => BASE[coin] ?? 2;
const MIN15 = 900;
// n velas de 15 min hasta ahora, alrededor del precio de la moneda: [t, o, h, l, c, v].
function bars(coin, n) {
  const p = base(coin);
  const end = Math.floor(Date.now() / 1000 / MIN15) * MIN15;
  return Array.from({ length: n }, (_, i) => {
    const t = end - (n - 1 - i) * MIN15;
    const c = p * (1 + 0.01 * Math.sin(i / 20));
    return [t, c * 0.999, c * 1.002, c * 0.998, c, 1000 + i];
  });
}
// Nuestro servidor falso: /api/mercado/velas. `fail` (moneda → true) da 503.
function apiVelas({ fail = () => false, delay = () => 0, seen = [] } = {}) {
  return [
    /xztraders-socios\.netlify\.app\/api\/mercado\/velas/,
    async (route) => {
      const u = new URL(route.request().url());
      const coin = u.searchParams.get('moneda');
      seen.push(coin);
      await new Promise((r) => setTimeout(r, delay(coin)));
      if (fail(coin)) return route.fulfill({ status: 503, json: { ok: false, code: 'unavailable' } });
      const n = 300 + 100 * Number(u.searchParams.get('paginas') ?? 3);
      return route.fulfill({ json: { ok: true, moneda: coin, tf: u.searchParams.get('tf'), velas: bars(coin, n) } });
    },
  ];
}
// OKX falso (lo que usa la web si falla nuestro servidor), con su formato.
function okx({ fail = () => false, seen = [] } = {}) {
  return [
    /www\.okx\.com\/api\/v5\/market\//,
    async (route) => {
      const u = new URL(route.request().url());
      const coin = u.searchParams.get('instId').split('-')[0];
      seen.push(`${u.pathname.split('/').pop()}:${coin}`);
      if (fail(coin)) return route.fulfill({ status: 403, json: { code: '51001', msg: 'Instrument ID does not exist', data: [] } });
      if (u.pathname.endsWith('history-candles')) return route.fulfill({ json: { code: '0', data: [] } });
      const data = bars(coin, 300).reverse().map(([t, o, h, l, c, v]) => [String(t * 1000), String(o), String(h), String(l), String(c), '1', '1', String(v), '1']);
      return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { code: '0', data } });
    },
  ];
}
// «1.566,81» → 1566.81
const num = (txt) => Number(String(txt).replace(/\./g, '').replace(',', '.'));
const ready = (page, prefix, coin) => page.waitForFunction(([p, c]) => document.querySelector(`[data-${p}-status]`)?.textContent.startsWith(`${c}/USDT`), [prefix, coin], { timeout: 8000 });

describe('Volume Profile: todas las monedas', () => {
  it('BTC, ETH, SOL, XRP, DOGE y una de «Más monedas», cada una con sus precios y desde nuestro servidor', async () => {
    const seen = [];
    const direct = [];
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token, routes: [okx({ seen: direct }), apiVelas({ seen })] });
    await page.goto(`${s.web}/socios/volumen/`);
    await ready(page, 'vp', 'BTC');
    for (const coin of ['ETH', 'SOL', 'XRP', 'DOGE']) {
      await page.click(`[data-vp-coin="${coin}"]`);
      await ready(page, 'vp', coin);
      await page.waitForFunction(() => document.querySelector('[data-vp-msg]').hidden);
      const poc = num(await page.textContent('[data-vp-poc]'));
      assert.ok(Math.abs(poc / base(coin) - 1) < 0.03, `${coin}: POC ${poc} lejos de ${base(coin)}`);
      assert.match(await page.textContent('[data-vp-read]'), new RegExp(`^${coin} `));
      assert.equal(await page.locator(`[data-vp-coin="${coin}"]`).getAttribute('class').then((c) => c.includes('is-on')), true);
    }
    await page.selectOption('[data-vp-coins] select', 'BNB');
    await ready(page, 'vp', 'BNB');
    assert.ok(Math.abs(num(await page.textContent('[data-vp-poc]')) / 600 - 1) < 0.03);
    assert.deepEqual([...new Set(seen)], ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB']);
    assert.deepEqual(direct, [], 'con el servidor bien, nada directo a OKX');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('si nuestro servidor falla, las coge directamente de OKX', async () => {
    const direct = [];
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token, routes: [okx({ seen: direct }), apiVelas({ fail: () => true })] });
    await page.goto(`${s.web}/socios/volumen/`);
    await ready(page, 'vp', 'BTC');
    await page.click('[data-vp-coin="ETH"]');
    await ready(page, 'vp', 'ETH');
    assert.ok(Math.abs(num(await page.textContent('[data-vp-poc]')) / 1500 - 1) < 0.03);
    assert.ok(direct.includes('candles:ETH'), direct.join(' '));
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('si no cargan por ningún lado: aviso con la moneda, nada de la anterior y aviso al servidor', async () => {
    const errores = async () => (await s.api.stats.day(madridDay(Date.now())))['errores:web'] || 0;
    const antes = await errores();
    const fail = (c) => c === 'ETH';
    const { page, ctx } = await s.newPage({ device: MOBILE, token, webdriver: false, routes: [okx({ fail }), apiVelas({ fail })] });
    await page.goto(`${s.web}/socios/volumen/`);
    await ready(page, 'vp', 'BTC');
    assert.notEqual(await page.textContent('[data-vp-poc]'), '—');
    await page.click('[data-vp-coin="ETH"]');
    await page.waitForFunction(() => /No hemos podido cargar las velas de ETH/.test(document.querySelector('[data-vp-msg]').textContent));
    assert.equal(await page.locator('[data-vp-msg]').isVisible(), true);
    for (const sel of ['poc', 'vah', 'val', 'price']) assert.equal(await page.textContent(`[data-vp-${sel}]`), '—', sel);
    assert.equal(await page.textContent('[data-vp-read]'), '—');
    assert.match(await page.textContent('[data-vp-status]'), /Sin conexión/);
    // Y vuelve a BTC sin problema.
    await page.click('[data-vp-coin="BTC"]');
    await ready(page, 'vp', 'BTC');
    assert.equal(await page.locator('[data-vp-msg]').isHidden(), true);
    for (let t0 = Date.now(); Date.now() - t0 < 4000 && (await errores()) === antes; ) await new Promise((r) => setTimeout(r, 100));
    assert.equal((await errores()) - antes, 1, 'un aviso al servidor (registro web_error)');
    await ctx.close();
  });

  it('cambiando rápido de moneda, se queda la última (no la que tardó más)', async () => {
    const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token, routes: [okx(), apiVelas({ delay: (c) => (c === 'ETH' ? 1500 : 0) })] });
    await page.goto(`${s.web}/socios/volumen/`);
    await ready(page, 'vp', 'BTC');
    await page.click('[data-vp-coin="ETH"]'); // tarda
    await page.click('[data-vp-coin="SOL"]');
    await ready(page, 'vp', 'SOL');
    await page.waitForTimeout(2000); // llega ETH, tarde
    assert.match(await page.textContent('[data-vp-status]'), /^SOL\/USDT/);
    assert.ok(Math.abs(num(await page.textContent('[data-vp-poc]')) / 60 - 1) < 0.03);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('en el móvil, con otra moneda, no se sale de lado', async () => {
    const { page, ctx, errors } = await s.newPage({ device: MOBILE, token, routes: [okx(), apiVelas()] });
    await page.goto(`${s.web}/socios/volumen/`);
    await ready(page, 'vp', 'BTC');
    await page.click('[data-vp-coin="DOGE"]');
    await ready(page, 'vp', 'DOGE');
    assert.equal(await overflow(page), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Fibonacci y EMA 200: también otras monedas', () => {
  for (const [path, prefix] of [['/socios/fibonacci/', 'fib'], ['/socios/ema/', 'ema']]) {
    it(`${path}: ETH y XRP cargan desde nuestro servidor`, async () => {
      const seen = [];
      const { page, ctx, errors } = await s.newPage({ device: DESKTOP, token, routes: [okx(), apiVelas({ seen })] });
      await page.goto(`${s.web}${path}`);
      await ready(page, prefix, 'BTC');
      for (const coin of ['ETH', 'XRP']) {
        await page.click(`[data-${prefix}-coin="${coin}"]`);
        await ready(page, prefix, coin);
        assert.equal(await page.locator(`[data-${prefix}-msg]`).isHidden(), true, coin);
      }
      if (prefix === 'ema') assert.ok(Math.abs(num(await page.textContent('[data-ema-price]')) / 0.5 - 1) < 0.03);
      assert.deepEqual([...new Set(seen)], ['BTC', 'ETH', 'XRP']);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
});
