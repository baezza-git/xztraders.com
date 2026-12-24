import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { lookupFrom } from '../src/consulta.js';
import { DAY_MS, dayStart } from '../src/history.js';

// Consultar un UID desde la administración (src/consulta.js, GET /api/admin/uid).
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', TORNEO_ADMIN_KEY: 'clave-admin-larga' };
const NOW = Date.UTC(2026, 11, 24, 10);
const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8;

let calls;
const fake = async (url) => {
  const u = new URL(url);
  const p = Object.fromEntries(u.searchParams);
  calls.push([u.pathname.split('/').pop(), p]);
  let data = [];
  if (u.pathname.endsWith('/invite/user/info')) data = p.openId === 'LBA6I92849' ? { openId: 'LBA6I92849', inviteResult: true, directInvitation: true } : { inviteResult: false };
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
    data = p.subInOutType === 'IN_REBATE' ? [{ subInOutType: 'IN_REBATE', assetCode: 'USDT', assetNum: '1.8', status: 'completed', createTime: day(2026, 12, 11), extra: { a: 1 } }] : [];
  }
  return Response.json({ result: 'true', error_code: 0, data, ts: 1 });
};
const api = (q, key = ENV.TORNEO_ADMIN_KEY) =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/uid?${q}`, { headers: { Origin: 'https://xztraders.com', 'X-Admin-Key': key } }), ENV, { fetchImpl: fake, now: NOW, sleep: async () => {} }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

beforeEach(() => {
  resetState();
  calls = [];
});

describe('consultar UID (administración)', () => {
  it('día a día desde la fecha, lo pagado y el 10 % de la comisión', async () => {
    const r = await api('uid=lba6i92849&desde=2026-12-10');
    assert.equal(r.ok, true);
    assert.equal(r.uid, 'LBA6I92849');
    assert.equal(r.desde, '2026-12-10');
    assert.deepEqual(r.days, [
      { date: '2026-12-12', volume: 20000, fee: 12 },
      { date: '2026-12-10', volume: 10000, fee: 6 },
    ]);
    assert.deepEqual(r.total, { volume: 30000, fee: 18, paid: 16.2, discount: 1.8, share: 1.8 });
    assert.deepEqual(r.lbank, { turnover: 30000, fee: 18, payFee: 16.2 });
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
    assert.equal((await api('uid=LBA6I92849&desde=2027-01-30')).code, 'bad_date');
    assert.equal((await api('uid=LBA6I92849&desde=ayer')).code, 'bad_date');
    assert.equal((await api('uid=LBA6I92849&desde=2026-12-10', 'otra-clave-larga')).status, 401);
  });

  it('movimientos de su cuenta: prueba los tipos (3 como mucho) y dice cuáles valen', async () => {
    const r = await api('uid=LBA6I92849&desde=2026-12-10&tipos=in_deposit,IN_REBATE,IN_NOPE,IN_OTHER');
    assert.equal(r.ok, true);
    assert.deepEqual(r.tipos, [
      { tipo: 'IN_DEPOSIT', ok: true, list: [] },
      { tipo: 'IN_REBATE', ok: true, list: [{ subInOutType: 'IN_REBATE', assetCode: 'USDT', assetNum: '1.8', status: 'completed', createTime: day(2026, 12, 11) }] },
      { tipo: 'IN_NOPE', ok: false, error: '无效的参数' },
    ]);
    assert.equal(calls.length, 3); // solo /money/detail/list, sin user/info
    assert.equal(Number(calls[0][1].startTime), day(2026, 12, 10));
    assert.equal((await api('uid=LBA6I92849&desde=2026-12-10&tipos=1;drop')).code, 'bad_type');
  });

  it('más de 90 días atrás se queda en 90', () => {
    assert.equal(lookupFrom('2026-01-01', NOW), dayStart(NOW) - 89 * DAY_MS);
    assert.equal(lookupFrom('2026-12-10', NOW), day(2026, 12, 10));
  });
});
