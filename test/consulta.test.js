import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { lookupFrom, receivedByDay } from '../src/consulta.js';
import { DAY_MS, dayStart } from '../src/history.js';

// Consultar un UID desde la administración (src/consulta.js, GET /api/admin/uid).
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const ADMIN_TOKEN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, Date.UTC(2026, 11, 24), 24 * 365);
const NOW = Date.UTC(2026, 11, 24, 10);
const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8;

let calls;
const fake = async (url) => {
  const u = new URL(url);
  const p = Object.fromEntries(u.searchParams);
  calls.push([u.pathname.split('/').pop(), p]);
  let data = [];
  if (u.pathname.endsWith('/invite/user/info')) data = p.openId === 'LBA0TEST01' ? { openId: 'LBA0TEST01', inviteResult: true, directInvitation: true } : { inviteResult: false };
  else if (u.pathname.endsWith('/trade/user'))
    data = [
      { statsDate: day(2026, 12, 9), tradeAmt: '9999', feeAmt: '6' }, // antes de la fecha: fuera
      { statsDate: day(2026, 12, 10), tradeAmt: '10000', feeAmt: '6' },
      { statsDate: day(2026, 12, 12), tradeAmt: '20000', feeAmt: '12' },
      { statsDate: day(2026, 12, 13), tradeAmt: '0', feeAmt: '0' },
    ];
  else if (u.pathname.endsWith('/tradeTotalNew')) data = { turnover: '30000', fee: '18', payFee: '16.2', remark: 'x' };
  else if (u.pathname.endsWith('/money/detail/list')) {
    if (!['IN_DEPOSIT', 'IN_REBATE'].includes(p.subInOutType)) return Response.json({ result: 'false', error_code: 10001, msg: '无效的参数', ts: 1 });
    data = p.subInOutType === 'IN_DEPOSIT' && p.startTime < day(2026, 12, 1) ? [{ subInOutType: 'On-chain Deposit', assetCode: 'USDT', assetNum: '154', status: 'Completed', createTime: day(2026, 12, 1) + 3600e3 }] : [];
  }
  return Response.json({ result: 'true', error_code: 0, data, ts: 1 });
};
const api = (q, key = ADMIN_TOKEN) =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/uid?${q}`, { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${key}` } }), ENV, { fetchImpl: fake, now: NOW, sleep: async () => {} }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

beforeEach(() => {
  resetState();
  calls = [];
});

describe('consultar UID (administración)', () => {
  it('día a día desde la fecha, lo pagado y el 10 % de la comisión', async () => {
    const r = await api('uid=lba0test01&desde=2026-12-10');
    assert.equal(r.ok, true);
    assert.equal(r.uid, 'LBA0TEST01');
    assert.equal(r.desde, '2026-12-10');
    assert.deepEqual(r.days, [
      { date: '2026-12-12', volume: 20000, fee: 12 },
      { date: '2026-12-10', volume: 10000, fee: 6 },
    ]);
    assert.deepEqual(r.total, { volume: 30000, fee: 18, paid: 16.2, discount: 1.8, share: 1.8 });
    assert.deepEqual(r.lbank, { turnover: 30000, fee: 18, payFee: 16.2 });
    // Depósitos: solo IN_DEPOSIT (el único tipo que acepta LBANK).
    assert.deepEqual(r.deposits, []);
    assert.equal(calls.find(([n]) => n === 'list')[1].subInOutType, 'IN_DEPOSIT');
    // Desde el inicio del día de LBANK de esa fecha y solo futuros.
    const trade = calls.find(([n]) => n === 'user')[1];
    assert.equal(Number(trade.startTime), day(2026, 12, 10));
    assert.equal(trade.tradeType, '1');
    assert.equal(calls.find(([n]) => n === 'tradeTotalNew')[1].userType, 'SELF');
  });

  it('no referido, UID o fecha malos y sin la clave', async () => {
    const no = await api('uid=LBA0000000&desde=2026-12-10');
    assert.equal(no.invited, false);
    assert.equal(calls.length, 1); // solo user/info
    assert.equal((await api('uid=hola&desde=2026-12-10')).code, 'invalid_uid');
    assert.equal((await api('uid=LBA0TEST01&desde=2027-01-30')).code, 'bad_date');
    assert.equal((await api('uid=LBA0TEST01&desde=ayer')).code, 'bad_date');
    assert.equal((await api('uid=LBA0TEST01&desde=2026-12-10', 'otra-clave-larga')).status, 401);
  });

  it('depósitos desde la fecha', async () => {
    const r = await api('uid=LBA0TEST01&desde=2026-11-20');
    assert.deepEqual(r.deposits, [{ time: day(2026, 12, 1) + 3600e3, amount: 154, asset: 'USDT', kind: 'On-chain Deposit', status: 'Completed' }]);
  });

  it('más de 90 días atrás se queda en 90', () => {
    assert.equal(lookupFrom('2026-01-01', NOW), dayStart(NOW) - 89 * DAY_MS);
    assert.equal(lookupFrom('2026-12-10', NOW), day(2026, 12, 10));
  });
});

// «Le devolvió LBANK»: lo que LBANK ingresó al socio cada día de tu comisión.
describe('consultar UID: «Le devolvió LBANK» por día', () => {
  let received; // día (inicio) → filas de trade_with_deduction
  let failDay = null;
  const sleeps = [];
  const fakeRec = async (url) => {
    const u = new URL(url);
    const p = Object.fromEntries(u.searchParams);
    calls.push([u.pathname.split('/').pop(), p]);
    if (!u.pathname.endsWith('trade_with_deduction')) return Response.json({ result: 'true', error_code: 0, data: [], ts: 1 });
    if (Number(p.startTime) === failDay) return Response.json({ result: 'false', error_code: 10009, msg: 'busy', ts: 1 });
    const rows = received[Number(p.startTime)] || [];
    return Response.json({ result: 'true', error_code: 0, data: rows.slice(Number(p.start), Number(p.start) + Number(p.pageSize)), ts: 1 });
  };
  const rec = (q, key = ADMIN_TOKEN) =>
    handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/uid?${q}`, { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${key}` } }), ENV, { fetchImpl: fakeRec, now: NOW, sleep: async (ms) => sleeps.push(ms) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  beforeEach(() => {
    received = {
      [day(2026, 12, 12)]: [{ openId: 'LBA0TEST01', fee: '302.9839', commission: '0.01405858' }],
      [day(2026, 12, 13)]: [{ openId: 'LBA0TEST01', fee: '8.3747', commission: '0.83746959' }],
    };
    failDay = null;
    sleeps.length = 0;
  });

  it('día a día: lo que recibió y su comisión, de un solo día de LBANK y de ese socio', async () => {
    const r = await rec('uid=lba0test01&devuelto=2026-12-13,2026-12-12');
    assert.equal(r.status, 200);
    assert.deepEqual(r, {
      status: 200,
      ok: true,
      uid: 'LBA0TEST01',
      dias: [
        { date: '2026-12-13', estado: 'ok', devuelto: 0.83746959, comision: 8.3747 },
        { date: '2026-12-12', estado: 'ok', devuelto: 0.01405858, comision: 302.9839 },
      ],
    });
    const asked = calls.filter(([n]) => n === 'trade_with_deduction').map(([, p]) => p);
    assert.equal(asked.length, 2);
    assert.equal(Number(asked[0].startTime), day(2026, 12, 13));
    assert.equal(Number(asked[0].endTime), day(2026, 12, 13) + DAY_MS - 1);
    assert.equal(asked[0].openId, 'LBA0TEST01');
    assert.deepEqual(sleeps, [1200]); // despacio: LBANK deja 5 consultas cada 10 s
  });

  it('el día que LBANK aún no ha pagado (antes de las 10:02 de China del día siguiente): «pendiente», sin preguntar', async () => {
    // NOW = 24-12 10:00 UTC: el 23 ya se pagó (24-12 02:02 UTC); el 24, todavía no.
    const r = await rec('uid=LBA0TEST01&devuelto=2026-12-24,2026-12-23');
    assert.deepEqual(r.dias, [{ date: '2026-12-24', estado: 'pendiente' }, { date: '2026-12-23', estado: 'ok', devuelto: 0, comision: 0 }]);
    assert.equal(calls.filter(([n]) => n === 'trade_with_deduction').length, 1);
  });

  it('si LBANK trae a otros socios, solo cuenta el suyo (y busca en las páginas siguientes)', async () => {
    const others = Array.from({ length: 100 }, (_, i) => ({ openId: `LBA0OTRO${i}`, fee: '1', commission: '0.1' }));
    received[day(2026, 12, 14)] = [...others, { openId: 'LBA0TEST01', fee: '2.9722', commission: '0.29722159' }];
    const r = await rec('uid=LBA0TEST01&devuelto=2026-12-14');
    assert.deepEqual(r.dias, [{ date: '2026-12-14', estado: 'ok', devuelto: 0.29722159, comision: 2.9722 }]);
    assert.deepEqual(calls.filter(([n]) => n === 'trade_with_deduction').map(([, p]) => p.start), ['0', '100']);
  });

  it('LBANK falla un día: ese día «error» y los demás bien; los días cerrados se guardan 10 minutos', async () => {
    failDay = day(2026, 12, 12);
    const r = await rec('uid=LBA0TEST01&devuelto=2026-12-13,2026-12-12');
    assert.deepEqual(r.dias.map((d) => d.estado), ['ok', 'error']);
    calls = [];
    failDay = null;
    const again = await rec('uid=LBA0TEST01&devuelto=2026-12-13,2026-12-12');
    assert.deepEqual(again.dias.map((d) => d.estado), ['ok', 'ok']);
    // El 13 ya estaba guardado: solo se pregunta por el 12.
    assert.deepEqual(calls.filter(([n]) => n === 'trade_with_deduction').map(([, p]) => Number(p.startTime)), [day(2026, 12, 12)]);
  });

  it('días malos: más de 5, formato, fecha imposible, futura o de hace más de 90 días; UID malo; sin la clave', async () => {
    for (const d of ['2026-12-01,2026-12-02,2026-12-03,2026-12-04,2026-12-05,2026-12-06', 'ayer', '2026-02-30', '2027-01-30', '2026-01-01', '', '2026-12-1']) {
      assert.equal((await rec(`uid=LBA0TEST01&devuelto=${d}`)).code, 'bad_date', d);
    }
    assert.equal((await rec('uid=LBA0TEST01&devuelto=2026-12-12,2026-12-12')).dias.length, 1); // repetidos: una vez
    assert.equal((await rec('uid=hola&devuelto=2026-12-12')).code, 'invalid_uid');
    assert.equal((await rec('uid=LBA0TEST01&devuelto=2026-12-12', 'otra-clave-larga')).status, 401);
    assert.equal(calls.filter(([n]) => n === 'trade_with_deduction').length, 1);
  });

  it('sin tiempo (la función corta a los 10 s): los días que faltan, «sin_tiempo»', async () => {
    let t = 0;
    const r = await receivedByDay({ uid: 'LBA0TEST01', dias: '2026-12-13,2026-12-12', now: NOW, config: { apiKey: 'k', secretKey: 's' }, fetchImpl: fakeRec, sleep: async () => {}, clock: () => (t += 5000) });
    assert.deepEqual(r.dias.map((d) => d.estado), ['ok', 'sin_tiempo']);
  });
});
