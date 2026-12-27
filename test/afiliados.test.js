import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { memoryAccounts } from '../src/cuentas.js';
import { memoryStats } from '../src/estadisticas.js';
import { exchangeDay, exchangeStats } from '../src/afiliados.js';
import { dayStart, DAY_MS } from '../src/history.js';

// Datos de afiliado del panel de admin (GET /api/admin/exchange, src/afiliados.js).
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', BINGX_API_KEY: 'bk', BINGX_API_SECRET: 'bs', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_KEY: 'service', RESEND_API_KEY: 're_test' };
const NOW = Date.UTC(2026, 11, 24, 12); // 24 dic, 13:00 en España, 20:00 en China
const TODAY = dayStart(NOW);
const ADMIN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, NOW, 8);
let accounts, calls, fail;

const ok = (data) => new Response(JSON.stringify({ result: 'true', error_code: 0, data, ts: NOW }), { status: 200 });
const team = [
  { openId: 'LBA0OWNER', createTime: NOW - 400 * DAY_MS, directInvitation: false, kycStatus: 1, deposit: true, transaction: true },
  { openId: 'LBA0HOY1', createTime: NOW - 2 * 3_600_000, directInvitation: true, kycStatus: 0, deposit: false, transaction: false },
  { openId: 'LBA0HOY2', createTime: NOW - 3_600_000, directInvitation: true, kycStatus: 1, deposit: true, transaction: false },
  { openId: 'LBA0AYER', createTime: NOW - DAY_MS, directInvitation: true, kycStatus: 1, deposit: true, transaction: true },
  { openId: 'LBA0VIEJO', createTime: NOW - 40 * DAY_MS, directInvitation: false, kycStatus: 1, deposit: true, transaction: true },
];

function fakeFetch(url) {
  const u = new URL(url);
  const p = Object.fromEntries(u.searchParams);
  calls.push(u.pathname);
  if (fail.has(u.pathname)) return Promise.resolve(new Response(JSON.stringify({ result: 'false', error_code: 10009, msg: 'Too many requests' }), { status: 200 }));
  switch (u.pathname) {
    case '/affiliate-api/v2/userInfo/apiKeyToUid':
      return Promise.resolve(ok({ openId: 'LBA0OWNER' }));
    case '/affiliate-api/v2/invite/user/team/list':
      return Promise.resolve(ok(p.start === '0' ? team : []));
    case '/affiliate-api/v2/trade/user/team':
      // Equipo (con el dueño): ayer 10.000 de volumen y 6 de comisiones; anteayer 5.000 y 3.
      return Promise.resolve(ok([
        { openId: 'LBA0OWNER', statsDate: TODAY - DAY_MS, tradeAmt: '10000', feeAmt: '6' },
        { openId: 'LBA0OWNER', statsDate: TODAY - 2 * DAY_MS, tradeAmt: '5000', feeAmt: '3' },
      ]));
    case '/affiliate-api/v2/trade/user':
      return Promise.resolve(ok([{ statsDate: TODAY - DAY_MS, tradeAmt: '1000', feeAmt: '0.6' }]));
    case '/affiliate-api/v2/future/tradeTotalNew':
      return Promise.resolve(ok(p.userType === 'ALL' ? { turnover: '2500', fee: '1.5', payFee: '1.5' } : { turnover: '500', fee: '0.3', payFee: '0.3' }));
    case '/affiliate-api/v2/commission/stats/symbol/list':
      assert.equal(p.tradeType, '10');
      return Promise.resolve(ok([
        { openId: 'LBA0OWNER', coinSymbol: 'usdt', amount: '4.2', usdtAmount: '4.2', statsDate: TODAY - DAY_MS },
        { openId: 'LBA0OWNER', coinSymbol: 'usdt', amount: '2', usdtAmount: '0', statsDate: TODAY - 3 * DAY_MS },
        { openId: 'LBA0OWNER', coinSymbol: 'usdt', amount: '9', usdtAmount: '9', statsDate: TODAY - 20 * DAY_MS },
      ]));
    case '/affiliate-api/v2/commission/unsettled':
      return Promise.resolve(ok([{ openId: 'LBA0HOY2', coin: 'usdt', returnCommission: '0.75' }, { openId: 'LBA0AYER', coin: 'usdt', returnCommission: '0.5' }]));
    case '/openApi/agent/v1/account/inviteAccountList':
      assert.equal(p.pageSize, '200');
      return Promise.resolve(new Response(JSON.stringify({ code: 0, data: { total: 3, list: [
        { uid: 12345678, registerDateTime: NOW - 3_600_000, directInvitation: true, kycResult: true, deposit: false, trade: false },
        { uid: 87654321, registerDateTime: NOW - 10 * DAY_MS, directInvitation: true, kycResult: true, deposit: true, trade: true },
        { uid: 11112222, registerDateTime: NOW - 400 * DAY_MS, directInvitation: false, kycResult: false, deposit: false, trade: false },
      ] } }), { status: 200 }));
    case '/openApi/agent/v1/reward/commissionDataList':
      return Promise.resolve(new Response(JSON.stringify({ code: 0, data: { list: [
        { uid: 111, commissionTime: TODAY - DAY_MS, swapTradingVolume: '7000' },
        { uid: 222, commissionTime: TODAY - DAY_MS, swapTradingVolume: '3000' },
        { uid: 333, commissionTime: TODAY, swapTradingVolume: '0' },
      ] } }), { status: 200 }));
    default:
      return Promise.resolve(new Response('{}', { status: 404 }));
  }
}

const get = (token = ADMIN, now = NOW) =>
  handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/exchange', { headers: { Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }), ENV, { now, accounts, stats: memoryStats(), ip: '9.9.9.9', fetchImpl: fakeFetch, sleep: async () => {} }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

describe('datos de afiliado (admin)', () => {
  beforeEach(async () => {
    resetState();
    calls = [];
    fail = new Set();
    accounts = memoryAccounts();
    await accounts.insert({ email: 'bx@example.com', pass_hash: 'x', exchange: 'bingx', uid: '12345678', verified: true, created_at: new Date(NOW).toISOString() });
    await accounts.insert({ email: 'hoy2@example.com', pass_hash: 'x', exchange: 'lbank', uid: 'LBA0HOY2', verified: true, created_at: new Date(NOW).toISOString() });
  });

  it('solo con la sesión de administración', async () => {
    assert.equal((await get(null)).code, 'no_session');
    assert.equal(calls.length, 0);
  });

  it('registros, volumen del equipo sin el dueño, tu comisión y BingX', async () => {
    const r = await get();
    assert.equal(r.ok, true);
    const { lbank, bingx } = r.exchange;
    assert.deepEqual(lbank.errores, []);
    // Equipo sin el dueño de la clave.
    assert.equal(lbank.equipo.total, 4);
    assert.equal(lbank.equipo.hoy, 2);
    assert.equal(lbank.equipo.ayer, 1);
    assert.equal(lbank.equipo.nuevos7, 3);
    assert.equal(lbank.equipo.nuevos30, 3);
    assert.equal(lbank.equipo.directos, 3);
    assert.equal(lbank.equipo.conDeposito, 3);
    assert.equal(lbank.equipo.enLaWeb, 1);
    assert.deepEqual(lbank.registrosHoy.map((m) => [m.uid, m.web, m.deposito]), [['LBA0HOY2', true, true], ['LBA0HOY1', false, false]]);
    // Volumen: el del equipo menos el del dueño.
    assert.equal(lbank.dias.length, 14);
    const day = (ms) => lbank.dias.find((d) => d.dia === exchangeDay(ms));
    assert.deepEqual([day(TODAY - DAY_MS).vol, day(TODAY - DAY_MS).fee, day(TODAY - DAY_MS).tuVol], [9000, 5.4, 1000]);
    assert.deepEqual([day(TODAY - 2 * DAY_MS).vol, day(TODAY - 2 * DAY_MS).fee], [5000, 3]);
    assert.deepEqual([day(NOW).vol, day(NOW).fee, day(NOW).tuVol], [2000, 1.2, 500]);
    assert.equal(lbank.dias.at(-1).dia, exchangeDay(NOW));
    // Tu comisión (USDT; si usdtAmount viene a 0 en una moneda estable, vale amount).
    assert.equal(day(TODAY - DAY_MS).comision, 4.2);
    assert.equal(day(TODAY - 3 * DAY_MS).comision, 2);
    assert.deepEqual(lbank.comision, { ayer: 4.2, d7: 6.2, d30: 15.2 });
    assert.equal(lbank.pendiente, 1.25);
    // BingX: volumen por día y cuántos operan.
    assert.equal(bingx.dias.find((d) => d.dia === exchangeDay(TODAY - DAY_MS)).vol, 10000);
    assert.equal(bingx.operan, 2);
    // BingX: registros de sus invitados.
    assert.deepEqual(bingx.errores, []);
    assert.deepEqual([bingx.equipo.total, bingx.equipo.hoy, bingx.equipo.nuevos30, bingx.equipo.conDeposito], [3, 1, 2, 1]);
    assert.deepEqual(bingx.registrosHoy.map((m) => [m.uid, m.web, m.kyc]), [['12345678', true, true]]);
    assert.equal(bingx.registros.length, 14);
  });

  it('una parte que falla no tumba las demás, y se guarda 3 minutos', async () => {
    fail.add('/affiliate-api/v2/commission/stats/symbol/list');
    const r = await get();
    assert.equal(r.ok, true);
    assert.equal(r.exchange.lbank.errores.length, 1);
    assert.match(r.exchange.lbank.errores[0], /^comisión: Too many requests/);
    assert.equal(r.exchange.lbank.comision, undefined);
    assert.equal(r.exchange.lbank.equipo.total, 4);
    const n = calls.length;
    await get(ADMIN, NOW + 60_000);
    assert.equal(calls.length, n);
    await get(ADMIN, NOW + 4 * 60_000);
    assert.ok(calls.length > n);
    // El dueño (24 h) y el equipo (10 min) no se vuelven a pedir.
    assert.equal(calls.filter((c) => c.endsWith('apiKeyToUid')).length, 1);
    assert.equal(calls.filter((c) => c.endsWith('team/list')).length, 1);
  });

  it('BingX: si el volumen va lento, los registros salen igual', async () => {
    let t = NOW;
    const slow = async (url) => {
      const res = await fakeFetch(url);
      // El volumen tarda 9 s: se pasa de los 8 s que hay para todo.
      if (new URL(url).pathname.endsWith('commissionDataList')) {
        await new Promise((r) => setImmediate(r));
        t += 9_000;
      }
      return res;
    };
    const env = { ...ENV, LBANK_API_KEY: '' };
    const { bingx } = await exchangeStats({ env, accounts, fetchImpl: slow, now: NOW, sleep: async () => {}, clock: () => t });
    assert.deepEqual(bingx.errores, []);
    assert.equal(bingx.equipo.total, 3);
    assert.equal(bingx.operan, 2);
  });

  it('BingX: si falla una parte, la otra sale', async () => {
    fail.add('/openApi/agent/v1/reward/commissionDataList');
    const a = (await get()).exchange.bingx;
    assert.equal(a.equipo.total, 3);
    assert.equal(a.dias, undefined);
    assert.equal(a.errores.length, 1);
    assert.match(a.errores[0], /^volumen: /);

    resetState();
    fail = new Set(['/openApi/agent/v1/account/inviteAccountList']);
    const b = (await get()).exchange.bingx;
    assert.equal(b.operan, 2);
    assert.equal(b.equipo, undefined);
    assert.equal(b.errores.length, 1);
    assert.match(b.errores[0], /^registros: /);
  });

  it('sin claves de BingX, solo LBANK', async () => {
    const env = { ...ENV, BINGX_API_KEY: '' };
    const r = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/exchange', { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${ADMIN}` } }), env, { now: NOW, accounts, stats: memoryStats(), fetchImpl: fakeFetch, sleep: async () => {} }).then((x) => x.json());
    assert.equal(r.exchange.bingx.configurado, false);
    assert.equal(r.exchange.lbank.configurado, true);
  });
});
