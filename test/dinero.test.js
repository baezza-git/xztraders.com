import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MONEY, SALDOS_KEY, dayBounds, madridStart, memberMoney, moneyAccounts } from '../src/dinero.js';
import { bingxSign } from '../src/bingx.js';

// Dinero de los socios para el informe diario (lo pidió el dueño el
// 29-12-2026): depósitos de ayer, los grandes y las bajadas grandes de saldo.
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', BINGX_API_KEY: 'bk', BINGX_API_SECRET: 'bs' };
const DAY = '2026-12-28';
const { desde, hasta } = dayBounds(DAY);
const NOW = hasta + 8 * 3_600_000; // 08:00 del 29 en Madrid

function mapStore(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null), set: async (k, v) => m.set(k, structuredClone(v)) };
}

// LBANK y BingX falsos. lb[uid]: { balance, deposits: [{ assetNum, assetCode, status, createTime }] }
function fakeExchanges({ lb = {}, bx = {}, calls = [], failLb = new Set() } = {}) {
  return async (url) => {
    const u = new URL(url);
    const p = Object.fromEntries(u.searchParams);
    calls.push({ host: u.host, path: u.pathname, p });
    if (u.host.includes('bingx')) {
      const query = u.search.slice(1).replace(/&signature=[0-9a-f]+$/, '');
      if (p.signature !== bingxSign(query, 'bs')) return Response.json({ code: 100001, msg: 'signature' });
      const user = bx[p.uid];
      if (u.pathname.endsWith('/inviteRelationCheck')) return Response.json({ code: 0, data: { uid: Number(p.uid), inviteResult: true, balanceVolume: String(user?.balance ?? 0) } });
      if (u.pathname.endsWith('/depositDetailList')) return Response.json({ code: 0, data: { list: (user?.deposits || []).filter((d) => d.bizTime >= Number(p.startTime) && d.bizTime <= Number(p.endTime)) } });
      return Response.json({ code: 100400, msg: 'unknown' });
    }
    const uid = p.openId || p.numOpenId;
    if (failLb.has(uid)) return Response.json({ result: false, error_code: 10000, msg: 'LBANK caído' }, { status: 500 });
    const user = lb[uid];
    if (u.pathname.endsWith('/invite/user/info')) return Response.json({ result: true, error_code: 0, data: { inviteResult: true, currencyTotalFeeAmt: String(user?.spot ?? user?.balance ?? 0), contractTotalFeeAmt: String(user?.futures ?? 0) } });
    if (u.pathname.endsWith('/money/detail/list')) {
      assert.equal(p.subInOutType, 'IN_DEPOSIT');
      return Response.json({ result: true, error_code: 0, data: (user?.deposits || []).filter((d) => d.createTime >= Number(p.startTime) && d.createTime <= Number(p.endTime)) });
    }
    return Response.json({ result: false, error_code: 1, msg: 'unknown' });
  };
}
const noSleep = async () => {};
const acc = (id, uid, extra = {}) => ({ id, email: `${id}@example.com`, uid, exchange: 'lbank', verified: true, mail_stage: 'activo', ...extra });

describe('dinero de los socios: el día y quién se mira', () => {
  it('el día de Madrid en ms (invierno y verano)', () => {
    assert.equal(new Date(madridStart('2026-12-28')).toISOString(), '2026-12-27T23:00:00.000Z');
    assert.equal(new Date(madridStart('2026-07-15')).toISOString(), '2026-07-14T22:00:00.000Z');
    assert.equal(hasta - desde, 86_400_000);
    // El día del cambio de hora (25 h).
    const oct = dayBounds('2026-10-25');
    assert.equal(oct.hasta - oct.desde, 25 * 3_600_000);
  });
  it('solo confirmados, referidos (sin fase «uid»), sin master y una vez por UID', () => {
    const list = moneyAccounts([
      acc('a', 'LBA0AAA'),
      acc('a2', 'lba0aaa'), // el mismo UID
      acc('b', 'LBA0BBB', { verified: false }),
      acc('c', 'LBA0CCC', { master: true }),
      acc('d', 'LBA0DDD', { mail_stage: 'uid' }),
      acc('e', '12345678', { exchange: 'bingx' }),
      acc('f', 'raro!', {}),
    ]);
    assert.deepEqual(list.map((a) => a.id), ['a', 'e']);
  });
});

describe('dinero de los socios: memberMoney', () => {
  const lb = {
    LBA0BALLENA: { spot: 300, futures: 2700, deposits: [{ assetNum: '2500', assetCode: 'USDT', status: 'Completed', createTime: desde + 3_600_000 }, { assetNum: '50', assetCode: 'USDC', status: 'Completed', createTime: desde + 7_200_000 }] },
    LBA0RETIRA: { balance: 200, deposits: [{ assetNum: '900', assetCode: 'USDT', status: 'Completed', createTime: desde - 3_600_000 }] }, // depósito de anteayer: no cuenta
    LBA0PIERDE: { balance: 700 },
    LBA0PENDIENTE: { balance: 10, deposits: [{ assetNum: '5000', assetCode: 'USDT', status: 'Processing', createTime: desde + 100 }] }, // sin completar: no
    LBA0BTC: { balance: 10, deposits: [{ assetNum: '0.5', assetCode: 'BTC', status: 'Completed', createTime: desde + 100 }] }, // no es USDT: sale, pero no «grande»
  };
  const bx = { 87654321: { balance: 1500, deposits: [{ currencyName: 'USDT', currencyAmountVolume: '1200', bizTime: desde + 1000 }] } };
  const accounts = [acc('ballena', 'LBA0BALLENA', { alias: 'Ballena' }), acc('retira', 'LBA0RETIRA'), acc('pierde', 'LBA0PIERDE'), acc('pend', 'LBA0PENDIENTE'), acc('btc', 'LBA0BTC'), acc('bx', '87654321', { exchange: 'bingx' })];
  const prev = { at: NOW - 86_400_000, saldos: { ballena: 500, retira: 3000, pierde: 1000, pend: 10, btc: 10, bx: 300 } };

  it('depósitos de ayer (grandes primero), saldo de ahora y bajadas grandes', async () => {
    const store = mapStore({ [SALDOS_KEY]: prev });
    const calls = [];
    const m = await memberMoney({ env: ENV, accounts, store, day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx, calls }), sleep: noSleep });
    assert.deepEqual([m.socios, m.leidos, m.fallos, m.sinTiempo, m.ok], [6, 6, 0, 0, true]);
    assert.deepEqual(m.depositos.map((d) => [d.id, d.amount, d.asset, d.grande]), [['ballena', 2500, 'USDT', true], ['bx', 1200, 'USDT', true], ['ballena', 50, 'USDC', false], ['btc', 0.5, 'BTC', false]]);
    assert.equal(m.depositos[0].alias, 'Ballena');
    const s = Object.fromEntries(m.saldos.map((x) => [x.id, x]));
    assert.deepEqual([s.ballena.antes, s.ballena.ahora, s.ballena.cambio], [500, 3000, 2500], 'spot + futuros');
    // Bajadas grandes: 500 o más y el 30 % del saldo. «pierde»: −300 (no llega a 500).
    assert.deepEqual(m.bajadas.map((x) => [x.id, x.cambio]), [['retira', -2800]]);
    assert.deepEqual(m.total, { ahora: 3000 + 200 + 700 + 10 + 10 + 1500, antes: 4820, ahoraComparable: 5420 });
    // Guarda los saldos de hoy para mañana.
    assert.deepEqual(store.m.get(SALDOS_KEY), { at: NOW, saldos: { ballena: 3000, retira: 200, pierde: 700, pend: 10, btc: 10, bx: 1500 } });
    // Los días pedidos: el de ayer en Madrid.
    const dep = calls.find((c) => c.path.endsWith('/money/detail/list'));
    assert.deepEqual([Number(dep.p.startTime), Number(dep.p.endTime)], [desde, hasta]);
  });

  it('el primer día (sin saldos guardados): sin bajadas, «antes» vacío', async () => {
    const m = await memberMoney({ env: ENV, accounts, store: mapStore(), day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: noSleep });
    assert.equal(m.bajadas.length, 0);
    assert.equal(m.total.antes, null);
    assert.ok(m.saldos.every((x) => x.antes === null && x.cambio === null));
  });

  it('un socio falla (LBANK caído): sigue con los demás, lo cuenta y guarda su saldo anterior', async () => {
    const store = mapStore({ [SALDOS_KEY]: prev });
    const waits = [];
    const m = await memberMoney({ env: ENV, accounts, store, day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx, failLb: new Set(['LBA0RETIRA']) }), sleep: async (t) => waits.push(t) });
    assert.deepEqual([m.leidos, m.fallos], [5, 1]);
    assert.ok(waits.includes(MONEY.retryMs), 'reintenta pasado el límite de LBANK');
    assert.equal(store.m.get(SALDOS_KEY).saldos.retira, 3000, 'se queda el de antes');
    assert.ok(!m.bajadas.length);
  });

  it('pausa entre consultas a LBANK (5 cada 10 s) y tope de tiempo', async () => {
    const waits = [];
    await memberMoney({ env: ENV, accounts: accounts.slice(0, 2), store: mapStore(), day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: async (t) => waits.push(t) });
    assert.deepEqual(waits, [MONEY.paceMs, MONEY.paceMs, MONEY.paceMs], '4 consultas: 3 pausas');
    let t = 0;
    const m = await memberMoney({ env: ENV, accounts, store: mapStore(), day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: noSleep, budgetMs: 10, clock: () => (t += 20) });
    assert.ok(m.sinTiempo > 0);
  });

  it('sin claves de LBANK o BingX, se saltan esos socios; sin almacén, sin comparar', async () => {
    const m = await memberMoney({ env: { ...ENV, LBANK_API_KEY: '' }, accounts, store: null, day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: noSleep });
    assert.deepEqual(m.saldos.map((x) => x.id), ['bx']);
    const none = await memberMoney({ env: {}, accounts, store: null, day: DAY, now: NOW, fetchImpl: () => assert.fail('no debe llamar'), sleep: noSleep });
    assert.equal(none.leidos, 0);
  });
});
