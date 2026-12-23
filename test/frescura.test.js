// Medición temporal de frescura (src/frescura.js): lee bien las respuestas de
// LBANK y BingX, no deja UID ni emails en la salida y se para sola.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FRESCURA_HASTA, runFrescura } from '../src/frescura.js';
import { dayStart } from '../src/history.js';

const NOW = Date.UTC(2026, 11, 24, 12, 0);
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', BINGX_API_KEY: 'bk', BINGX_API_SECRET: 'bs', SESSION_SECRET: 'x'.repeat(40) };
const today = dayStart(NOW);

function fakeFetch(calls) {
  return async (url) => {
    const u = new URL(url);
    calls.push(u.pathname);
    if (u.hostname.includes('bingx')) {
      let data = {};
      if (u.pathname.endsWith('inviteRelationCheck')) data = { inviteResult: true, deposit: true, trade: true, balanceVolume: '250.5' };
      if (u.pathname.endsWith('commissionDataList')) data = { list: [{ commissionTime: today, swapTradingVolume: '1200' }] };
      if (u.pathname.endsWith('depositDetailList')) data = { list: [{ currencyName: 'USDT', currencyAmountVolume: '100', createTime: NOW - 3_600_000 }] };
      return Response.json({ code: 0, data });
    }
    let data = null;
    if (u.pathname.endsWith('/invite/user/info')) data = { inviteResult: true, deposit: true, currencyTotalFeeAmt: '50', contractTotalFeeAmt: '75.5' };
    if (u.pathname.endsWith('/trade/user')) data = [{ statsDate: today - 86_400_000, tradeAmt: '5000', feeAmt: '3' }, { statsDate: today, tradeAmt: '800', feeAmt: '0.5' }];
    if (u.pathname.endsWith('/net/deposit/total')) data = { totalDeposit: '300' };
    if (u.pathname.endsWith('/money/detail/list')) data = [{ assetCode: 'USDT', assetNum: '100', status: 'completed', createTime: NOW - 600_000 }];
    return Response.json({ result: 'true', error_code: 0, data });
  };
}

const tournamentStore = { get: async () => ({ traders: [{ uid: 'LBA1234567', volumen: 9000 }, { uid: '998877', volumen: 10 }] }) };
const accounts = { all: async () => [{ uid: '55555555', exchange: 'bingx', verified: true, master: false, email: 'a@b.c' }, { uid: '1', exchange: 'bingx', verified: false }] };

describe('medición de frescura', () => {
  it('lee volumen por día, saldo y depósitos de LBANK y BingX', async () => {
    const calls = [];
    const out = await runFrescura({ env: ENV, now: NOW, tournamentStore, accounts, fetchImpl: fakeFetch(calls), sleep: async () => {} });
    assert.equal(out.lbank.length, 2);
    const a = out.lbank[0];
    assert.equal(a.depositoHoy, true);
    assert.equal(a.saldo, 125.5);
    assert.deepEqual(a.vol, { '2026-12-23': 5000, '2026-12-24': 800 });
    assert.equal(a.totalDep, 300);
    assert.equal(a.dep7, 1);
    assert.equal(a.dep7Ultimo, NOW - 600_000);
    assert.equal(out.bingx.length, 1);
    assert.deepEqual(out.bingx[0].vol, { '2026-12-24': 1200 });
    assert.equal(out.bingx[0].saldo, 250.5);
    assert.equal(out.bingx[0].dep7Ultimo, NOW - 3_600_000);
    assert.equal(calls.filter((p) => p.includes('affiliate-api')).length, 8);
  });

  it('no deja UID ni emails en la salida', async () => {
    const out = await runFrescura({ env: ENV, now: NOW, tournamentStore, accounts, fetchImpl: fakeFetch([]), sleep: async () => {} });
    const text = JSON.stringify(out);
    for (const secret of ['LBA1234567', '998877', '55555555', 'a@b.c']) assert.ok(!text.includes(secret), secret);
    assert.match(out.lbank[0].u, /^[0-9a-f]{6}$/);
  });

  it('se para sola en la fecha fijada', async () => {
    const calls = [];
    const out = await runFrescura({ env: ENV, now: FRESCURA_HASTA, tournamentStore, accounts, fetchImpl: fakeFetch(calls), sleep: async () => {} });
    assert.equal(out.skipped, 'terminada');
    assert.equal(calls.length, 0);
  });
});
