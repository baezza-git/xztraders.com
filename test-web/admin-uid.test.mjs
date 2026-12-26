// Administración, «Consultar UID» en el navegador: las tablas (futuros día a
// día y depósitos) caben en el móvil sin cortarse ni deslizarse de lado, con
// el día, el volumen, la comisión y el 10 % a la vista. Datos como los de un
// socio real (un día de 623.000 USDT), con LBANK simulado.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, memberAccount, overflow, start } from './ayuda.mjs';

let s;
before(async () => (s = await start()));
after(async () => s?.close());

const RESULT = {
  ok: true,
  uid: 'LBA0TEST01',
  invited: true,
  direct: true,
  desde: '2026-12-12',
  days: [
    ['2026-12-18', 532.93, 0.2133],
    ['2026-12-17', 813.02, 0.4614],
    ['2026-12-16', 43.93, 0.0264],
    ['2026-12-15', 995.18, 0.4917],
    ['2026-12-14', 4953.69, 2.9722],
    ['2026-12-13', 13957.83, 8.3747],
    ['2026-12-12', 623123.86, 302.9839],
  ].map(([date, volume, fee]) => ({ date, volume, fee })),
  total: { volume: 644440.02, fee: 315.5333, paid: 305.5333, discount: 10, share: 31.5533 },
  lbank: { turnover: 644440.0181, fee: 315.5333, payFee: 305.5333 },
  deposits: [{ time: Date.parse('2026-12-11T19:09:00Z'), amount: 305.95, asset: 'USDT', kind: 'On-chain Deposit', status: 'Completed' }],
};

// «Le devolvió LBANK» de cada día (lo de la captura del socio): todo bien
// menos el 12 dic (0,014 de ≈ 30,30). El 18 dic, LBANK no responde.
const BACK = { '2026-12-17': 0.04614382, '2026-12-16': 0.00263574, '2026-12-15': 0.04916529, '2026-12-14': 0.29722159, '2026-12-13': 0.83746959, '2026-12-12': 0.01405858 };
function uidRoute(asked = []) {
  return [
    /\/api\/admin\/uid/,
    async (r) => {
      const u = new URL(r.request().url());
      if (!u.searchParams.has('devuelto')) return r.fulfill({ json: RESULT });
      const dias = u.searchParams.get('devuelto').split(',');
      asked.push(dias);
      await new Promise((ok) => setTimeout(ok, 150));
      return r.fulfill({ json: { ok: true, uid: u.searchParams.get('uid'), dias: dias.map((date) => (date in BACK ? { date, estado: 'ok', devuelto: BACK[date], comision: 1 } : { date, estado: 'error' })) } });
    },
  ];
}

async function consult(device, asked) {
  const master = await memberAccount(s.api, { master: true });
  const p = await s.newPage({ device, routes: [uidRoute(asked)] });
  const { page } = p;
  await page.goto(`${s.web}/socios/admin/`);
  await page.fill('#adm-email', master.email);
  await page.fill('#adm-pass', master.password);
  await page.click('[data-adm-form] button[type="submit"]');
  await page.waitForSelector('[data-adm-content]:not([hidden])', { timeout: 8000 });
  await page.click('[data-adm-tab][href="#uid"]');
  await page.fill('[data-adm-uid] [name="uid"]', 'LBA0TEST01');
  await page.click('[data-adm-uid] button[type="submit"]');
  await page.waitForSelector('.adm-uid__out .adm-uid__days');
  // Espera a que se rellene «Le devolvió LBANK».
  await page.waitForFunction(() => document.querySelectorAll('.adm-uid__out .adm-uid__back.is-wait').length === 0, null, { timeout: 8000 });
  return p;
}
// Cada tabla: ¿cabe en su caja? ¿alguna celda se sale por la izquierda o la derecha?
const fits = (page) =>
  page.$$eval('.adm-uid__out table', (tables) =>
    tables.map((t) => {
      const box = t.closest('.adm-uid__out').getBoundingClientRect();
      const cells = [...t.querySelectorAll('th, td')].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0); // sin las escondidas
      return { wide: t.scrollWidth > t.parentElement.clientWidth + 1, out: cells.some((r) => r.left < box.left - 1 || r.right > box.right + 1) };
    }),
  );

describe('Consultar UID en la administración', () => {
  it('«Le devolvió LBANK»: de 5 en 5 días, uno detrás de otro', async () => {
    const asked = [];
    const { ctx, errors } = await consult(DESKTOP, asked);
    assert.deepEqual(asked, [['2026-12-18', '2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14'], ['2026-12-13', '2026-12-12']]);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  for (const [name, device] of [['móvil', MOBILE], ['móvil pequeño (320 px)', { ...MOBILE, viewport: { width: 320, height: 640 } }], ['escritorio', DESKTOP]]) {
    it(`${name}: las tablas caben enteras, sin cortar la fecha`, async () => {
      const { page, ctx, errors } = await consult(device);
      assert.deepEqual(await fits(page), [{ wide: false, out: false }, { wide: false, out: false }]);
      assert.equal(await overflow(page), false);
      // El día se ve (no solo «2026») y las cifras están todas.
      // Lo que se ve de cada fila (sin lo escondido: en el móvil, el volumen va debajo del día).
      const rows = await page.$$eval('.adm-uid__out .adm-uid__days:not(.adm-uid__deps) tbody tr', (trs) => trs.map((tr) => [...tr.children].filter((td) => td.offsetParent).map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
      assert.equal(rows.length, 7);
      const mobile = device !== DESKTOP;
      assert.deepEqual(rows[0], mobile ? ['18 dic 532,93 vol.', '0,2133', '0,0213', '—'] : ['18 dic', '532,93', '0,2133', '0,0213', '—']);
      assert.deepEqual(rows[5], mobile ? ['13 dic 13.957,83 vol.', '8,3747', '0,8375', '0,8375'] : ['13 dic', '13.957,83', '8,3747', '0,8375', '0,8375']);
      assert.deepEqual(rows[6], mobile ? ['12 dic 623.123,86 vol.', '302,9839', '30,2984', '0,0141 faltan 30,2843'] : ['12 dic', '623.123,86', '302,9839', '30,2984', '0,0141 faltan 30,2843']);
      // Verde si cuadra, rojo si falta; «—» si LBANK no respondió.
      const marks = await page.$$eval('.adm-uid__out .adm-uid__back', (tds) => tds.map((td) => (td.classList.contains('is-ok') ? 'ok' : td.classList.contains('is-low') ? 'falta' : '—')));
      assert.deepEqual(marks, ['—', 'ok', 'ok', 'ok', 'ok', 'ok', 'falta']);
      // Al pasar por encima, lo exacto que ingresó LBANK (8 decimales).
      assert.match(await page.locator('.adm-uid__out .adm-uid__back').last().getAttribute('title'), /^0,01405858 USDT\. Faltan ≈ 30,2843 USDT$/);
      assert.match(await page.textContent('.adm-uid__out'), /En rojo, si es menos del 10 %/);
      assert.match(await page.textContent('.adm-uid__out'), /Importes en USDT/);
      const dep = await page.$$eval('.adm-uid__out .adm-uid__deps tbody td', (tds) => tds.map((td) => td.textContent.trim()));
      assert.equal(dep.length, 3);
      assert.match(dep[0], /^11 dic, 20:09/);
      assert.match(dep[0], /On-chain Deposit/);
      assert.equal(dep[1], '305,95 USDT');
      assert.equal(dep[2], 'Completed');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
});
