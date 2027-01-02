import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIQ_KEY, MONEY, SALDOS_KEY, dayBounds, daySummary, estimateResults, madridStart, memberMoney, monthLiquidations, moneyAccounts } from '../src/dinero.js';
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
  const prev = { at: desde - 3_600_000, saldos: { ballena: 500, retira: 3000, pierde: 1000, pend: 10, btc: 10, bx: 300 } };

  it('depósitos de ayer (grandes primero), saldo de ahora y lo depositado desde el saldo anterior', async () => {
    const store = mapStore({ [SALDOS_KEY]: prev });
    const calls = [];
    const m = await memberMoney({ env: ENV, accounts, store, day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx, calls }), sleep: noSleep });
    assert.deepEqual([m.socios, m.leidos, m.fallos, m.sinTiempo, m.ok], [6, 6, 0, 0, true]);
    assert.deepEqual(m.depositos.map((d) => [d.id, d.amount, d.asset, d.grande]), [['ballena', 2500, 'USDT', true], ['bx', 1200, 'USDT', true], ['ballena', 50, 'USDC', false], ['btc', 0.5, 'BTC', false]]);
    assert.equal(m.depositos[0].alias, 'Ballena');
    const s = Object.fromEntries(m.saldos.map((x) => [x.id, x]));
    assert.deepEqual([s.ballena.antes, s.ballena.ahora, s.ballena.cambio], [500, 3000, 2500], 'spot + futuros');
    // Depositado desde el saldo anterior (USDT/USDC, aunque sea de antes de ayer; el BTC no).
    assert.deepEqual([s.ballena.depositado, s.bx.depositado, s.retira.depositado, s.btc.depositado], [2550, 1200, 900, 0]);
    assert.deepEqual(m.total, { ahora: 3000 + 200 + 700 + 10 + 10 + 1500, antes: 4820, ahoraComparable: 5420 });
    // Guarda los saldos de hoy para mañana.
    assert.deepEqual(store.m.get(SALDOS_KEY), { at: NOW, saldos: { ballena: 3000, retira: 200, pierde: 700, pend: 10, btc: 10, bx: 1500 } });
    // Los depósitos se piden desde el saldo anterior (o desde ayer) hasta ahora.
    const dep = calls.find((c) => c.path.endsWith('/money/detail/list'));
    assert.deepEqual([Number(dep.p.startTime), Number(dep.p.endTime)], [desde - 3_600_000, NOW]);
    // Si el saldo anterior es de después del inicio de ayer, desde ayer (la lista de depósitos de ayer, entera).
    const late = [];
    await memberMoney({ env: ENV, accounts: accounts.slice(0, 1), store: mapStore({ [SALDOS_KEY]: { ...prev, at: desde + 8 * 3_600_000 } }), day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx, calls: late }), sleep: noSleep });
    assert.equal(Number(late.find((c) => c.path.endsWith('/money/detail/list')).p.startTime), desde);
  });

  it('el primer día (sin saldos guardados): «antes» vacío, sin resultados', async () => {
    const m = await memberMoney({ env: ENV, accounts, store: mapStore(), day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: noSleep });
    assert.deepEqual(estimateResults(m, new Set(['ballena', 'retira'])), { perdidas: [], ganancias: [], retiradas: [] });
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
    assert.ok(!m.saldos.some((x) => x.id === 'retira'));
  });

  it('pausa entre consultas a LBANK (5 cada 10 s) y tope de tiempo', async () => {
    const waits = [];
    await memberMoney({ env: ENV, accounts: accounts.slice(0, 2), store: mapStore(), day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: async (t) => waits.push(t) });
    assert.deepEqual(waits, [MONEY.paceMs, MONEY.paceMs, MONEY.paceMs], '4 consultas: 3 pausas');
    let t = 0;
    const m = await memberMoney({ env: ENV, accounts, store: mapStore(), day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: noSleep, budgetMs: 10, clock: () => (t += 20) });
    assert.ok(m.sinTiempo > 0);
  });

  it('BingX: cada consulta firmada con la hora de ese momento, aunque el informe empezara hace minutos', async () => {
    // Como BingX: rechaza una hora de más de 5 s de diferencia (30-12-2026:
    // los 6 socios de BingX fallaron así porque se firmaba con la hora del principio).
    const strict = fakeExchanges({ lb, bx });
    const fetchImpl = async (url) => {
      const u = new URL(url);
      if (u.host.includes('bingx') && Math.abs(Number(u.searchParams.get('timestamp')) - Date.now()) > 5_000) return Response.json({ code: 100421, msg: 'Invalid or expired timestamp' });
      return strict(url);
    };
    const m = await memberMoney({ env: ENV, accounts, store: mapStore(), day: DAY, now: Date.now() - 3 * 60_000, fetchImpl, sleep: noSleep });
    assert.equal(m.fallos, 0);
    assert.equal(m.saldos.find((x) => x.id === 'bx')?.ahora, 1500, 'el de BingX se lee');
  });

  it('BingX: un UID que no es tu referido no cuenta como fallo (da error o lo dice)', async () => {
    const answers = [
      { code: 100004, msg: 'The user is neither your direct nor indirect referee.' },
      { code: 0, data: { inviteResult: false } },
    ];
    for (const answer of answers) {
      const base = fakeExchanges({ lb, bx });
      const fetchImpl = async (url) => (new URL(url).host.includes('bingx') ? Response.json(answer) : base(url));
      const m = await memberMoney({ env: ENV, accounts, store: mapStore(), day: DAY, now: NOW, fetchImpl, sleep: noSleep });
      assert.equal(m.fallos, 0);
      assert.ok(!m.saldos.some((x) => x.id === 'bx'));
      assert.equal(m.leidos, accounts.length - 1, 'los demás se leen');
    }
  });

  it('sin claves de LBANK o BingX, se saltan esos socios; sin almacén, sin comparar', async () => {
    const m = await memberMoney({ env: { ...ENV, LBANK_API_KEY: '' }, accounts, store: null, day: DAY, now: NOW, fetchImpl: fakeExchanges({ lb, bx }), sleep: noSleep });
    assert.deepEqual(m.saldos.map((x) => x.id), ['bx']);
    const none = await memberMoney({ env: {}, accounts, store: null, day: DAY, now: NOW, fetchImpl: () => assert.fail('no debe llamar'), sleep: noSleep });
    assert.equal(none.leidos, 0);
  });
});

// Lo que el dueño quiere ver: quién perdió dinero operando y las posibles
// liquidaciones de SUS socios. Ningún exchange lo da: se estima con el saldo.
describe('dinero de los socios: resultado estimado (estimateResults)', () => {
  const row = (id, antes, ahora, depositado = 0) => ({ id, email: `${id}@example.com`, exchange: 'lbank', uid: 'LBA0X', antes, ahora, cambio: ahora - antes, depositado });
  const money = {
    saldos: [
      row('pierde', 1000, 700), // operó: −300
      row('liquidado', 600, 20, 400), // operó: 600 + 400 depositados → 20: −980 (98 %): posible liquidación
      row('gana', 500, 650, 100), // operó: +50 (los 100 depositados no son ganancia)
      row('deposita', 100, 1100, 1000), // operó: 0 (solo depositó)
      row('retira', 3000, 200), // no operó: posible retirada
      row('quieto', 300, 295), // no operó: −5, ruido (menos de 20)
      row('nuevo', null, 500), // sin saldo anterior: nada
      row('redondeo', 100, 99.5), // operó: −0,5, ruido
    ],
  };
  const operaron = new Set(['pierde', 'liquidado', 'gana', 'deposita', 'nuevo', 'redondeo']);
  it('pérdidas (la mayor primero), ganancias, posibles liquidaciones y posibles retiradas', () => {
    const r = estimateResults(money, operaron);
    assert.deepEqual(r.perdidas.map((p) => [p.id, p.resultado, p.liquidacion]), [['liquidado', -980, true], ['pierde', -300, false]]);
    assert.deepEqual(r.ganancias.map((p) => [p.id, p.resultado]), [['gana', 50]]);
    assert.deepEqual(r.retiradas.map((p) => [p.id, p.resultado]), [['retira', -2800]]);
  });
  it('perder justo la mitad ya es «posible liquidación»; un poco menos, no', () => {
    const r = estimateResults({ saldos: [row('a', 1000, 500), row('b', 1000, 501)] }, new Set(['a', 'b']));
    assert.deepEqual(r.perdidas.map((p) => [p.id, p.liquidacion]), [['a', true], ['b', false]]);
    assert.equal(MONEY.liquidationShare, 0.5);
  });
  it('sin saber quién operó (null): toda bajada, pérdida «incierta»; sin retiradas', () => {
    const r = estimateResults(money, null);
    assert.deepEqual(r.perdidas.map((p) => [p.id, p.incierto]), [['retira', true], ['liquidado', true], ['pierde', true], ['quieto', true]]);
    assert.deepEqual(r.retiradas, []);
  });
  it('sin datos: vacío', () => {
    assert.deepEqual(estimateResults(null, new Set()), { perdidas: [], ganancias: [], retiradas: [] });
  });
});

// Liquidaciones estimadas por día y acumuladas del mes (lo pidió el dueño).
describe('dinero de los socios: liquidaciones por día y del mes', () => {
  const store = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => m.set(k, v) }; };
  const res = {
    perdidas: [{ resultado: -980, liquidacion: true }, { resultado: -300.4, liquidacion: false }, { resultado: -20, liquidacion: true }],
    ganancias: [{ resultado: 50 }],
  };
  it('resumen del día: cuántas liquidaciones y cuánto se perdió en ellas', () => {
    assert.deepEqual(daySummary(res), { liquidaciones: 2, liquidado: 1000, perdidas: 3, perdido: 1300.4, ganancias: 1, ganado: 50 });
    assert.deepEqual(daySummary({ perdidas: [], ganancias: [] }), { liquidaciones: 0, liquidado: 0, perdidas: 0, perdido: 0, ganancias: 0, ganado: 0 });
  });
  it('suma el mes día a día; repetir el informe del mismo día no cuenta dos veces; otro mes empieza de cero', async () => {
    const s = store();
    const d = (liquidaciones, liquidado) => ({ liquidaciones, liquidado, perdidas: liquidaciones, perdido: liquidado, ganancias: 0, ganado: 0 });
    await monthLiquidations({ store: s, day: '2026-11-30', resumen: d(5, 5000) });
    await monthLiquidations({ store: s, day: '2026-12-27', resumen: d(1, 400) });
    await monthLiquidations({ store: s, day: '2026-12-28', resumen: d(2, 900) });
    let m = await monthLiquidations({ store: s, day: '2026-12-28', resumen: d(3, 1000) }); // repetido: sustituye
    assert.equal(m.mes, '2026-12');
    assert.deepEqual(m.dias.map((x) => [x.day, x.liquidaciones]), [['2026-12-27', 1], ['2026-12-28', 3]]);
    assert.deepEqual([m.total.liquidaciones, m.total.liquidado], [4, 1400], 'noviembre no cuenta');
    // Sin resumen (el primer día, o sin datos): solo lee, no guarda.
    m = await monthLiquidations({ store: s, day: '2026-12-29' });
    assert.deepEqual([m.dias.length, m.total.liquidaciones], [2, 4]);
    assert.ok(!s.m.get(LIQ_KEY).dias['2026-12-29']);
    // Enero empieza de cero.
    m = await monthLiquidations({ store: s, day: '2027-01-01', resumen: d(1, 100) });
    assert.deepEqual([m.mes, m.dias.length, m.total.liquidaciones], ['2027-01', 1, 1]);
  });
  it('guarda solo los últimos 100 días y aguanta datos rotos', async () => {
    const s = store();
    s.m.set(LIQ_KEY, { dias: { '2026-01-01': { liquidaciones: 9 }, '2026-12-01': { liquidaciones: 'x', liquidado: null } } });
    const m = await monthLiquidations({ store: s, day: '2026-12-28', resumen: daySummary(res) });
    assert.ok(!s.m.get(LIQ_KEY).dias['2026-01-01'], 'el de hace casi un año se borra');
    assert.deepEqual([m.dias.length, m.total.liquidaciones, m.total.liquidado], [2, 2, 1000]);
    const empty = store();
    empty.m.set(LIQ_KEY, 'basura');
    assert.equal((await monthLiquidations({ store: empty, day: '2026-12-28' })).total.liquidaciones, 0);
  });
});
