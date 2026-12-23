// Medición temporal de frescura (src/frescura.js): lee bien las respuestas de
// LBANK y BingX, no deja UID ni emails en lo que guarda y se para sola.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FRESCURA_HASTA, isDeepRun, runFrescura, saveRows } from '../src/frescura.js';
import { dayStart } from '../src/history.js';

const NOW = Date.UTC(2026, 11, 24, 12, 0); // minuto 0: pasada completa (depósitos)
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', BINGX_API_KEY: 'bk', BINGX_API_SECRET: 'bs', SESSION_SECRET: 'x'.repeat(40) };
const today = dayStart(NOW);

function fakeFetch(calls) {
  return async (url) => {
    const u = new URL(url);
    calls.push(u.pathname + (u.searchParams.get('uid') ? '?uid' : ''));
    if (u.hostname.includes('bingx')) {
      let data = {};
      if (u.pathname.endsWith('inviteRelationCheck')) data = { uid: u.searchParams.get('uid'), inviteResult: true, deposit: true, trade: true, balanceVolume: '250.5' };
      if (u.pathname.includes('/v2/reward/commissionDataList')) data = { list: [{ uid: 777001, commissionTime: today, tradingVolume: '1500' }] };
      else if (u.pathname.endsWith('commissionDataList')) data = { list: [{ uid: 777001, commissionTime: today, swapTradingVolume: '1200' }, { uid: 777002, commissionTime: today, swapTradingVolume: '300' }, { uid: 777001, commissionTime: today - 86_400_000, swapTradingVolume: '100' }] };
      if (u.pathname.endsWith('depositDetailList')) data = { list: [{ uid: 1, currencyName: 'USDT', currencyAmountVolume: '100', createTime: NOW - 3_600_000 }] };
      return Response.json({ code: 0, data });
    }
    let data = null;
    if (u.pathname.endsWith('/invite/user/info')) data = { openId: 'LBA1234567', inviteResult: true, directInvitation: true, deposit: true, currencyTotalFeeAmt: '50', contractTotalFeeAmt: '75.5', createTime: 1 };
    if (u.pathname.endsWith('/trade/user')) data = [{ statsDate: today - 86_400_000, tradeAmt: '5000', feeAmt: '3' }, { statsDate: today, tradeAmt: '800', feeAmt: '0.5' }];
    if (u.pathname.endsWith('/apiKeyToUid')) data = { openId: 'LBA0000MASTER', numOpenId: 1 };
    if (u.pathname.endsWith('/tradeTotalNew')) data = { turnover: '640.5', fee: '0.4', payFee: '0.4' };
    if (u.pathname.endsWith('/tradePageNew')) data = { hasNext: false, resultList: [{ turnover: 40.5, tradetime: NOW / 1000 - 300, inserttime: NOW / 1000 - 290 }, { turnover: 600, tradetime: NOW / 1000 - 900, inserttime: NOW / 1000 - 890 }] };
    if (u.pathname.endsWith('/net/deposit/total')) data = { totalDeposit: '300' };
    if (u.pathname.endsWith('/money/detail/list')) data = [{ openId: 'LBA1234567', assetCode: 'USDT', assetNum: '100', status: 'completed', createTime: NOW - 600_000 }];
    return Response.json({ result: 'true', error_code: 0, data });
  };
}

const tournamentStore = { get: async () => ({ traders: [{ uid: 'LBA1234567', volumen: 9000 }, { uid: '998877', volumen: 10 }] }) };
const accounts = { all: async () => [{ uid: 'lba1234567', exchange: 'lbank', verified: true, master: false, email: 'a@b.c' }, { uid: 'LBA0000MASTER', exchange: 'lbank', verified: true, master: true }, { uid: 'LBA555', exchange: 'lbank', verified: false }] };
const run = (opts = {}) => runFrescura({ env: ENV, now: NOW, tournamentStore, accounts, sleep: async () => {}, clock: () => NOW, ...opts });

describe('medición de frescura', () => {
  it('LBANK: volumen y comisión por día, saldo y depósitos (sin repetir socios)', async () => {
    const calls = [];
    const { rows } = await run({ fetchImpl: fakeFetch(calls) });
    const lbank = rows.filter((r) => r.exchange === 'lbank' && r.u !== 'equipo');
    assert.equal(lbank.length, 2); // LBA1234567 (ranking y cuenta, una vez) y 998877; ni master ni sin verificar
    const a = lbank[0].datos;
    assert.equal(a.saldo, 125.5);
    assert.equal(a.info.deposit, true);
    assert.equal(a.info.openId, undefined);
    assert.deepEqual(a.vol, { '2026-12-23': 5000, '2026-12-24': 800 });
    assert.deepEqual(a.com, { '2026-12-23': 3, '2026-12-24': 0.5 });
    assert.equal(a.totalDep, 300);
    assert.equal(a.dep7, 1);
    assert.equal(a.dep7Ultimo, NOW - 600_000);
    assert.ok(!a.depCampos.includes('openId'));
    assert.equal(a.hoyVol, 640.5);
    assert.equal(a.ops, 2);
    assert.equal(a.opsVol, 640.5);
    assert.equal(a.opsUltima, NOW - 300_000);
    assert.equal(a.opsInsertada, NOW - 290_000);
    assert.equal(a.ayerVol, 640.5);
    assert.equal(a.ayerOps, 2);
    const eq = rows.find((r) => r.u === 'equipo').datos;
    assert.equal(eq.hoyVol, 640.5);
    assert.equal(eq.ops, 2);
    assert.deepEqual(eq.ultimas[0], [NOW - 300_000, NOW - 290_000, 40.5]);
    assert.equal(calls.filter((p) => p.includes('affiliate-api')).length, 19);
  });

  it('LBANK: entre pasadas completas, solo saldo y volumen', async () => {
    const calls = [];
    const now = NOW + 4 * 60_000;
    assert.equal(isDeepRun(now), false);
    const { rows } = await run({ now, fetchImpl: fakeFetch(calls) });
    assert.equal(rows.find((r) => r.exchange === 'lbank').datos.totalDep, undefined);
    assert.equal(calls.filter((p) => p.includes('affiliate-api')).length, 11);
  });

  it('BingX: todos los invitados por día y los que más operan', async () => {
    const { rows } = await run({ fetchImpl: fakeFetch([]) });
    const all = rows.find((r) => r.exchange === 'bingx' && r.u === 'todos').datos;
    assert.deepEqual(all.vol, { '2026-12-23': 100, '2026-12-24': 1500 });
    assert.equal(all.invitadosConDatos, 2);
    assert.deepEqual(rows.find((r) => r.u === 'todos-v2').datos, { vol: { '2026-12-24': 1500 }, filas: 1 });
    const top = rows.filter((r) => r.exchange === 'bingx' && !r.u.startsWith('todos'));
    assert.equal(top.length, 2);
    assert.deepEqual(top[0].datos.vol, { '2026-12-23': 100, '2026-12-24': 1200 });
    assert.equal(top[0].datos.saldo, 250.5);
    assert.equal(top[0].datos.dep7Ultimo, NOW - 3_600_000);
  });

  it('no deja UID ni emails en lo que guarda', async () => {
    const { rows } = await run({ fetchImpl: fakeFetch([]) });
    const text = JSON.stringify(rows);
    for (const secret of ['LBA1234567', 'lba1234567', '998877', '777001', '777002', 'a@b.c', 'MASTER']) assert.ok(!text.includes(secret), secret);
  });

  it('se para sola', async () => {
    const calls = [];
    assert.equal((await run({ now: FRESCURA_HASTA, fetchImpl: fakeFetch(calls) })).skipped, 'terminada');
    assert.equal(calls.length, 0);
  });

  it('guarda las filas en Supabase con la clave de servicio', async () => {
    let sent = null;
    await saveRows({ SUPABASE_URL: 'https://x.supabase.co/', SUPABASE_SERVICE_KEY: 'sb_secret_1' }, [{ at: 'a', exchange: 'meta', u: 'run', datos: {} }], async (url, init) => {
      sent = { url, init };
      return new Response(null, { status: 201 });
    });
    assert.equal(sent.url, 'https://x.supabase.co/rest/v1/frescura');
    assert.equal(sent.init.headers.apikey, 'sb_secret_1');
    assert.equal(JSON.parse(sent.init.body).length, 1);
  });
});
