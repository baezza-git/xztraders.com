import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { dayStart, DAY_MS } from '../src/history.js';

// Revenue: volumen y comisión de tus directos en LBANK y BingX (GET /api/admin/revenue, src/revenue.js)
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', BINGX_API_KEY: 'bk', BINGX_API_SECRET: 'bs', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const NOW = Date.UTC(2026, 11, 25, 12);
const ADMIN_AT = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, NOW, 8);
let calls;

const ok = (data) => new Response(JSON.stringify({ result: 'true', error_code: 0, data }), { status: 200 });
const bx = (data) => new Response(JSON.stringify({ code: 0, data }), { status: 200 });

function fakeFetch(url) {
  const u = new URL(url);
  const p = Object.fromEntries(u.searchParams);
  calls.push([u.pathname, p]);
  const path = u.pathname;
  if (path.endsWith('apiKeyToUid')) return Promise.resolve(ok({ openId: 'LBA0OWNER' }));
  if (path.endsWith('team/list')) return Promise.resolve(ok(p.start === '0' ? [{ openId: 'LBA0OWNER', directInvitation: true }, { openId: 'LBA0DIRECTO', directInvitation: true }, { openId: 'LBA0OTRO', directInvitation: true }, { openId: 'LBA0SUB', directInvitation: false }] : []));
  // El dueño, dos directos y uno de un subafiliado.
  if (path.endsWith('trade_with_deduction')) return Promise.resolve(ok(p.start === '0' ? [{ openId: 'LBA0OWNER', turnover: '99999' }, { openId: 'LBA0DIRECTO', turnover: '10000.5' }, { openId: 'LBA0OTRO', turnover: '2000' }, { openId: 'LBA0SUB', turnover: '50000' }] : []));
  if (path.endsWith('details/trade')) return Promise.resolve(ok(p.start === '0' ? [{ openId: 'LBA0DIRECTO', coin: 'usdt', commission: '3.2' }, { openId: 'LBA0OTRO', coin: 'usdt', commission: '0.8' }, { openId: 'LBA0OTRO', coin: 'btc', commission: '1' }, { openId: 'LBA0SUB', coin: 'usdt', commission: '9' }, { openId: 'LBA0OWNER', coin: 'usdt', commission: '40' }] : []));
  if (path.endsWith('unsettled')) return Promise.resolve(ok(p.start === '0' ? [{ openId: 'LBA0DIRECTO', coin: 'usdt', fee: '2', returnCommission: '1.4' }, { openId: 'LBA0SUB', coin: 'usdt', fee: '5', returnCommission: '3' }, { openId: 'LBA0OWNER', coin: 'usdt', fee: '9', returnCommission: '6' }] : []));
  if (path.endsWith('stats/symbol/list')) return Promise.resolve(ok([{ usdtAmount: '5' }, { usdtAmount: '1.5' }]));
  if (path.endsWith('inviteAccountList')) return Promise.resolve(bx({ list: [{ uid: 111, directInvitation: true }, { uid: 222, directInvitation: false }] }));
  if (path.endsWith('commissionDataList')) {
    // Solo en la primera ventana de 7 días hay datos.
    const first = Number(p.startTime) === dayStart(NOW) - 30 * DAY_MS;
    return Promise.resolve(bx({ list: first ? [{ uid: 111, tradingVolume: '3000', commissionVolume: '1.25' }, { uid: 222, tradingVolume: '7000', commissionVolume: '4' }] : [] }));
  }
  return Promise.resolve(new Response('{}', { status: 404 }));
}

const get = (query = '') =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/revenue${query}`, { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${ADMIN_AT}` } }), ENV, { now: NOW, fetchImpl: fakeFetch, sleep: async () => {} }).then((r) => r.json());

describe('revenue (admin)', () => {
  beforeEach(() => {
    resetState();
    calls = [];
  });

  it('solo con la sesión de administración', async () => {
    const r = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/revenue', { headers: { Origin: 'https://xztraders.com' } }), ENV, { now: NOW, fetchImpl: fakeFetch }).then((x) => x.json());
    assert.equal(r.code, 'no_session');
    assert.equal(calls.length, 0);
  });

  it('volumen de los directos (sin el dueño ni los subafiliados) y la comisión que te pagan; y la suma', async () => {
    const { revenue: r } = await get('?dias=30');
    assert.equal(r.dias, 30);
    assert.deepEqual([r.desde, r.hasta], [dayStart(NOW) - 30 * DAY_MS, dayStart(NOW) - 1]);
    // LBANK: lo que te ha pagado (stats/symbol/list). BingX: la comisión de todos tus invitados.
    assert.deepEqual([r.lbank.volumen, r.lbank.comision, r.lbank.operaron, r.lbank.errores], [12000.5, 6.5, 2, []]);
    assert.deepEqual([r.bingx.volumen, r.bingx.comision, r.bingx.operaron, r.bingx.comisionOk, r.bingx.errores], [3000, 5.25, 1, true, []]);
    assert.deepEqual(r.total, { volumen: 15000.5, comision: 11.75, completo: true });
    assert.ok(!calls.some(([path]) => path.endsWith('details/trade')));
    // LBANK hasta ayer (máx. 30 días); BingX en ventanas de 7 días.
    const twd = calls.find(([path]) => path.endsWith('trade_with_deduction'))[1];
    assert.deepEqual([Number(twd.startTime), Number(twd.endTime)], [r.desde, r.hasta]);
    assert.equal(calls.filter(([path]) => path.endsWith('commissionDataList')).length, 5);
  });

  it('periodo por defecto 30 días; ayer = 1 día; y se guarda 10 minutos', async () => {
    const { revenue: def } = await get('?dias=99');
    assert.equal(def.dias, 30);
    const { revenue: y } = await get('?dias=1');
    assert.deepEqual([y.dias, y.desde], [1, dayStart(NOW) - DAY_MS]);
    const before = calls.length;
    await get('?dias=1');
    assert.equal(calls.length, before);
  });

  it('hoy: lo que LBANK aún no te ha pagado; BingX, sin dato hasta mañana', async () => {
    const { revenue: r } = await get('?periodo=hoy');
    assert.equal(r.periodo, 'hoy');
    assert.deepEqual([r.lbank.comision, r.lbank.volumen, r.lbank.operaron], [10.4, null, 1]);
    assert.deepEqual([r.bingx.comision, r.bingx.volumen, r.bingx.sinDatos], [null, null, true]);
    assert.deepEqual(r.total, { volumen: null, comision: 10.4, completo: false });
    assert.ok(!calls.some(([path]) => path.endsWith('trade_with_deduction')));
  });

  it('este mes: del día 1 (hora de China) hasta ayer; el día 1, sin días cerrados', async () => {
    const { revenue: r } = await get('?periodo=mes');
    assert.equal(r.periodo, 'mes');
    assert.equal(r.desde, Date.UTC(2026, 11, 1) - 8 * 3_600_000);
    assert.equal(r.hasta, dayStart(NOW) - 1);
    assert.equal(r.lbank.volumen, 12000.5);
    resetState();
    calls = [];
    const day1 = Date.UTC(2026, 11, 1, 2); // 1 dic, 10:00 en China
    const r1 = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/revenue?periodo=mes', { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, day1, 8)}` } }), ENV, { now: day1, fetchImpl: fakeFetch, sleep: async () => {} }).then((x) => x.json());
    assert.deepEqual([r1.revenue.total.volumen, r1.revenue.total.comision], [0, 0]);
    assert.equal(calls.length, 0);
  });

  it('si BingX no manda la comisión, no enseña un 0 falso', async () => {
    const plain = fakeFetch;
    const noCommission = (url) => (new URL(url).pathname.endsWith('commissionDataList') ? Promise.resolve(bx({ list: [{ uid: 111, swapTradingVolume: '500' }] })) : plain(url));
    const r = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/revenue?dias=7', { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${ADMIN_AT}` } }), ENV, { now: NOW, fetchImpl: noCommission, sleep: async () => {} }).then((x) => x.json());
    assert.equal(r.revenue.bingx.comisionOk, false);
    assert.equal(r.revenue.bingx.volumen, 500);
    assert.equal(r.revenue.total.completo, false);
  });
});
