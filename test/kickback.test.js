import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

// ¿El 10 % devuelto con el código vale para todos? (GET /api/admin/kickback, src/kickback.js)
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const NOW = Date.UTC(2026, 11, 25, 20);
const H = 3_600_000;
const CAMBIO = NOW - 5 * H;
const ADMIN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, NOW, 8);
let fills, calls;

const ok = (data) => new Response(JSON.stringify({ result: 'true', error_code: 0, data }), { status: 200 });
const team = [
  { openId: 'LBA0OWNER', createTime: NOW - 900 * 86_400_000 },
  { openId: 'LBA0VIEJO', createTime: NOW - 60 * 86_400_000 },
  { openId: 'LBA0OTRO', createTime: NOW - 30 * 86_400_000 },
  { openId: 'LBA0NUEVO', createTime: NOW - 2 * H },
];
// Una operación: comisión de 1 USDT y tu parte `parte` (0,8 = 80 %).
const fill = (uid, t, parte, ratio = String(parte * 100)) => ({ memberOpenId: uid, tradetime: Math.floor(t / 1000), fee: '1', payFee: '1', commission: String(parte), rebateRatio: ratio });

function fakeFetch(url) {
  const u = new URL(url);
  const p = Object.fromEntries(u.searchParams);
  calls.push(u.pathname);
  if (u.pathname.endsWith('apiKeyToUid')) return Promise.resolve(ok({ openId: 'LBA0OWNER' }));
  if (u.pathname.endsWith('team/list')) return Promise.resolve(ok(p.start === '0' ? team : []));
  if (u.pathname.endsWith('tradePageNew')) {
    assert.equal(p.userType, 'ALL');
    return Promise.resolve(ok({ resultList: fills.filter((f) => f.tradetime * 1000 >= Number(p.startTime)), hasNext: false }));
  }
  return Promise.resolve(new Response('{}', { status: 404 }));
}

const get = (query = '') =>
  handleApi(new Request(`https://xztraders-socios.netlify.app/api/admin/kickback${query}`, { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${ADMIN}` } }), ENV, { now: NOW, fetchImpl: fakeFetch, sleep: async () => {} }).then((r) => r.json());

describe('comprobación del 10 % (admin)', () => {
  beforeEach(() => {
    resetState();
    calls = [];
  });

  it('solo con la sesión de administración', async () => {
    const r = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/kickback', { headers: { Origin: 'https://xztraders.com' } }), ENV, { now: NOW, fetchImpl: fakeFetch }).then((x) => x.json());
    assert.equal(r.code, 'no_session');
    assert.equal(calls.length, 0);
  });

  it('vale para todos: la parte de los socios antiguos baja del 80 al 70 %', async () => {
    fills = [fill('LBA0VIEJO', CAMBIO - 3 * H, 0.8), fill('LBA0VIEJO', CAMBIO + H, 0.7), fill('LBA0OTRO', CAMBIO - H, 0.8), fill('LBA0OTRO', CAMBIO + 2 * H, 0.7), fill('LBA0NUEVO', CAMBIO + 3 * H, 0.7), fill('LBA0OWNER', CAMBIO + H, 0)];
    const { kickback: k } = await get(`?cambio=${CAMBIO}`);
    assert.equal(k.veredicto.clave, 'todos');
    const viejo = k.socios.find((s) => s.uid === 'LBA0VIEJO');
    assert.deepEqual([viejo.antiguo, viejo.parteAntes, viejo.parteDespues, viejo.ratioAntes, viejo.ratioDespues], [true, 80, 70, ['80'], ['70']]);
    assert.equal(k.socios.find((s) => s.uid === 'LBA0NUEVO').antiguo, false);
    assert.ok(!k.socios.some((s) => s.uid === 'LBA0OWNER'));
  });

  it('solo los nuevos: los antiguos siguen en el 80 %', async () => {
    fills = [fill('LBA0VIEJO', CAMBIO - 3 * H, 0.8), fill('LBA0VIEJO', CAMBIO + H, 0.8), fill('LBA0NUEVO', CAMBIO + 3 * H, 0.7)];
    const { kickback: k } = await get(`?cambio=${CAMBIO}`);
    assert.equal(k.veredicto.clave, 'nuevos');
  });

  it('esperando: ningún socio antiguo ha operado después del cambio', async () => {
    fills = [fill('LBA0VIEJO', CAMBIO - 3 * H, 0.8), fill('LBA0NUEVO', CAMBIO + 3 * H, 0.7)];
    const { kickback: k } = await get(`?cambio=${CAMBIO}`);
    assert.equal(k.veredicto.clave, 'esperando');
  });

  it('sin hora: detecta cuándo baja la parte; las operaciones sin comisión aún no cuentan', async () => {
    fills = [fill('LBA0VIEJO', CAMBIO - 3 * H, 0.8), fill('LBA0VIEJO', CAMBIO - H, 0.8), fill('LBA0VIEJO', CAMBIO + H, 0.7), { ...fill('LBA0VIEJO', NOW - 60_000, 0.7), commission: '' }];
    const { kickback: k } = await get();
    assert.equal(k.veredicto.clave, 'detectado');
    const viejo = k.socios[0];
    assert.equal(viejo.cambioDetectado, CAMBIO + H);
    assert.equal(k.sinComision, 1);
    assert.equal(k.ops, 4);
  });
});
