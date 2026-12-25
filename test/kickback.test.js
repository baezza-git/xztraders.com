import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { dayStart, DAY_MS } from '../src/history.js';

// ¿El 10 % devuelto con el código vale para todos? (GET /api/admin/kickback, src/kickback.js)
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const H = 3_600_000;
const CAMBIO = Date.UTC(2026, 11, 25, 17, 26); // 18:26 en España = 26 dic en China
const ADMIN_AT = (now) => createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, now, 8);
let calls, received;

const ok = (data) => new Response(JSON.stringify({ result: 'true', error_code: 0, data }), { status: 200 });
const team = [
  { openId: 'LBA0OWNER', createTime: CAMBIO - 900 * DAY_MS },
  { openId: 'LBA0VIEJO', createTime: CAMBIO - 60 * DAY_MS },
  { openId: 'LBA0OTRO', createTime: CAMBIO - 30 * DAY_MS },
  { openId: 'LBA0NUEVO', createTime: CAMBIO + 2 * H },
];

function fakeFetch(url) {
  const u = new URL(url);
  const p = Object.fromEntries(u.searchParams);
  calls.push([u.pathname, p]);
  if (u.pathname.endsWith('apiKeyToUid')) return Promise.resolve(ok({ openId: 'LBA0OWNER' }));
  if (u.pathname.endsWith('team/list')) return Promise.resolve(ok(p.start === '0' ? team : []));
  if (u.pathname.endsWith('tradePageNew')) return Promise.resolve(ok({ resultList: [{ memberOpenId: 'LBA0VIEJO', tradetime: (CAMBIO - H) / 1000 }, { memberOpenId: 'LBA0VIEJO', tradetime: (CAMBIO + H) / 1000 }], hasNext: false }));
  if (u.pathname.endsWith('trade_with_deduction')) {
    // Antes del cambio nadie recibe; después, lo que diga cada prueba.
    const after = Number(p.startTime) >= dayStart(CAMBIO);
    return Promise.resolve(ok(after ? received : [{ openId: 'LBA0VIEJO', fee: '10', commission: '0' }, { openId: 'LBA0OTRO', fee: '4', commission: '0' }]));
  }
  if (u.pathname.endsWith('unsettled')) return Promise.resolve(ok([{ openId: 'LBA0VIEJO', coin: 'usdt', fee: '2', netFee: '2', returnCommission: '1.4' }]));
  return Promise.resolve(new Response('{}', { status: 404 }));
}

const get = (now, query = `?cambio=${CAMBIO}`) =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/kickback${query}`, { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${ADMIN_AT(now)}` } }), ENV, { now, fetchImpl: fakeFetch, sleep: async () => {} }).then((r) => r.json());

describe('comprobación del 10 % (admin)', () => {
  beforeEach(() => {
    resetState();
    calls = [];
    received = [];
  });

  it('solo con la sesión de administración', async () => {
    const r = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/kickback', { headers: { Origin: 'https://xztraders.com' } }), ENV, { now: CAMBIO, fetchImpl: fakeFetch }).then((x) => x.json());
    assert.equal(r.code, 'no_session');
    assert.equal(calls.length, 0);
  });

  it('sin la hora del cambio, la pide', async () => {
    const { kickback: k } = await get(CAMBIO + H, '');
    assert.equal(k.veredicto.clave, 'sin_hora');
    assert.equal(calls.length, 0);
  });

  it('el mismo día: espera a que LBANK liquide, pero ya cuenta las operaciones y lo pendiente', async () => {
    const { kickback: k } = await get(CAMBIO + 2 * H);
    assert.equal(k.veredicto.clave, 'esperando_dia');
    assert.match(k.veredicto.texto, /1 socio antiguo ha operado/);
    assert.ok(!calls.some(([path, p]) => path.endsWith('trade_with_deduction') && Number(p.startTime) >= dayStart(CAMBIO)));
    const viejo = k.socios.find((s) => s.uid === 'LBA0VIEJO');
    assert.deepEqual([viejo.antiguo, viejo.opsAntes, viejo.opsDespues, viejo.feeAntes, viejo.recibeAntes, viejo.pendiente, viejo.pendientePct], [true, 1, 1, 10, 0, 1.4, 70]);
    // El tramo de antes acaba justo antes del día del cambio.
    const before = calls.find(([path]) => path.endsWith('trade_with_deduction'))[1];
    assert.equal(Number(before.endTime), dayStart(CAMBIO) - 1);
  });

  it('vale para todos: los socios antiguos que operan ya reciben comisión', async () => {
    received = [{ openId: 'LBA0VIEJO', fee: '6', commission: '0.6' }, { openId: 'LBA0OTRO', fee: '3', commission: '0.3' }, { openId: 'LBA0NUEVO', fee: '1', commission: '0.1' }];
    const now = dayStart(CAMBIO) + DAY_MS + 12 * H;
    const { kickback: k } = await get(now);
    assert.equal(k.veredicto.clave, 'todos');
    const after = calls.filter(([path]) => path.endsWith('trade_with_deduction')).at(-1)[1];
    assert.deepEqual([Number(after.startTime), Number(after.endTime)], [dayStart(CAMBIO), dayStart(now)]);
    assert.equal(k.socios.find((s) => s.uid === 'LBA0NUEVO').antiguo, false);
    assert.ok(!k.socios.some((s) => s.uid === 'LBA0OWNER'));
  });

  it('solo los nuevos: los antiguos operan pero no reciben nada', async () => {
    received = [{ openId: 'LBA0VIEJO', fee: '6', commission: '0' }, { openId: 'LBA0NUEVO', fee: '1', commission: '0.1' }];
    const { kickback: k } = await get(dayStart(CAMBIO) + DAY_MS + 12 * H);
    assert.equal(k.veredicto.clave, 'nuevos');
  });
});
