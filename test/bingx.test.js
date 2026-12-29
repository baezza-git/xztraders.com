import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { bingxSign, checkBingxMember, parseBingxUid, syncBingxVolumes } from '../src/bingx.js';
import { handleApi, resetState } from '../src/handler.js';
import { readSession } from '../src/session.js';
import { DAY_MS, dayStart } from '../src/history.js';

const NOW = Date.UTC(2026, 10, 27, 12);
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), BINGX_API_KEY: 'bk', BINGX_API_SECRET: 'bs', ALLOWED_ORIGINS: 'https://socios.xztraders.com' };

// BingX falso. users[uid]: { invited, direct, deposit, balance, registered, volume: { [día]: USDT }, deposits: [USDT] }
function fakeBingx(users, calls = []) {
  return async (url, init) => {
    const u = new URL(url);
    const p = Object.fromEntries(u.searchParams);
    calls.push({ path: u.pathname, p, key: init?.headers?.['X-BX-APIKEY'] });
    const query = u.search.slice(1).replace(/&signature=[0-9a-f]+$/, '');
    if (p.signature !== bingxSign(query, 'bs')) return Response.json({ code: 100001, msg: 'signature' });
    const user = users[p.uid];
    if (u.pathname.endsWith('/inviteRelationCheck')) {
      if (!user) return Response.json({ code: 100450, msg: `user-not-exist(${p.uid})` });
      return Response.json({ code: 0, data: { uid: Number(p.uid), inviteResult: user.invited ?? true, directInvitation: user.direct ?? true, deposit: user.deposit ?? true, trade: true, balanceVolume: String(user.balance ?? 0), registerDateTime: user.registered ?? NOW - 400 * DAY_MS } });
    }
    if (u.pathname.endsWith('/commissionDataList')) {
      const from = Number(p.startTime);
      const to = Number(p.endTime);
      if (to - from > 30 * DAY_MS) return Response.json({ code: 100400, msg: 'daysRange-over-30' });
      const list = Object.entries(user?.volume || {})
        .filter(([d]) => Number(d) >= from && Number(d) <= to)
        .map(([d, v]) => ({ uid: Number(p.uid), commissionTime: Number(d), swapTradingVolume: String(v), tradingVolume: String(v) }));
      return Response.json({ code: 0, data: { list, total: list.length } });
    }
    if (u.pathname.endsWith('/depositDetailList')) {
      const list = (user?.deposits || []).map((v, i) => ({ bizType: 1, currencyName: user.coins?.[i] || 'USDT', currencyAmountVolume: String(v), bizTime: NOW - DAY_MS }));
      return Response.json({ code: 0, data: { list: Number(p.startTime) > NOW - 90 * DAY_MS ? list : [] } });
    }
    return Response.json({ code: 100400, msg: 'unknown' });
  };
}

const today = dayStart(NOW);
const users = {
  1111111: { balance: 500, volume: { [today - 2 * DAY_MS]: 600_000, [today - 100 * DAY_MS]: 500_000 } }, // 1,1M → PLATA
  2222222: { invited: false },
  3333333: { direct: false },
  4444444: { balance: 20, deposits: [60, 50], volume: {} }, // 110 depositados
  5555555: { balance: 20, deposits: [60], volume: {} }, // 60: no llega
  6666666: { balance: 0, deposits: [70, 40, 500], coins: ['USDC', 'USDT', 'BTC'], volume: {} }, // 70 USDC + 40 USDT = 110 (el BTC no cuenta)
};

describe('BingX', () => {
  beforeEach(() => resetState());

  it('UID de BingX: solo números', () => {
    assert.equal(parseBingxUid(' 1234 5678 '), '12345678');
    assert.equal(parseBingxUid('LBA1234'), null);
  });

  it('firma la consulta, cuenta el volumen de futuros en tramos de 30 días y no pasa de un año', async () => {
    const calls = [];
    const r = await checkBingxMember('1111111', { apiKey: 'bk', secretKey: 'bs', requireDirect: true }, fakeBingx(users, calls), NOW);
    assert.equal(r.ok, true);
    assert.equal(r.stats.exchange, 'bingx');
    assert.equal(r.stats.tierId, 'plata');
    assert.equal(r.stats.rango, 'Plata V', 'el rango va en la sesión (menú)');
    assert.equal(r.stats.lifetime, 1_100_000);
    assert.equal(r.stats.deposit.ok, true); // saldo de 500
    const volume = calls.filter((c) => c.path.endsWith('/commissionDataList'));
    assert.ok(volume.every((c) => Number(c.p.endTime) - Number(c.p.startTime) <= 30 * DAY_MS && Number(c.p.startTime) >= NOW - 366 * DAY_MS));
    assert.ok(calls.every((c) => c.key === 'bk'));
  });

  it('no invitado, invitado de otro y UID que no existe', async () => {
    const cfg = { apiKey: 'bk', secretKey: 'bs', requireDirect: true };
    assert.deepEqual(await checkBingxMember('2222222', cfg, fakeBingx(users), NOW), { ok: false, code: 'not_registered' });
    assert.deepEqual(await checkBingxMember('3333333', cfg, fakeBingx(users), NOW), { ok: false, code: 'not_direct' });
    assert.deepEqual(await checkBingxMember('9999999', cfg, fakeBingx(users), NOW), { ok: false, code: 'not_registered' });
  });

  it('depósito mínimo: suma los depósitos de USDT si el saldo no llega', async () => {
    const cfg = { apiKey: 'bk', secretKey: 'bs', requireDirect: true };
    assert.deepEqual((await checkBingxMember('4444444', cfg, fakeBingx(users), NOW)).stats.deposit, { ok: true, amount: 110 });
    assert.deepEqual((await checkBingxMember('5555555', cfg, fakeBingx(users), NOW)).stats.deposit, { ok: false, amount: 60 });
    assert.deepEqual((await checkBingxMember('6666666', cfg, fakeBingx(users), NOW)).stats.deposit, { ok: true, amount: 110 });
  });

  it('/api/login con BingX: sesión de BingX, todos los indicadores y sin premios', async () => {
    const res = await handleApi(new Request('https://xztraders-socios.netlify.app/api/login', { method: 'POST', body: JSON.stringify({ uid: '1111111', exchange: 'bingx' }) }), ENV, { fetchImpl: fakeBingx(users), now: NOW, ip: '1.2.3.4' });
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(readSession(body.token, ENV.SESSION_SECRET, NOW).stats.exchange, 'bingx');
    assert.equal(body.profile.prizes, undefined);
    assert.deepEqual(body.profile.benefits.filter((b) => b.unlocked).map((b) => b.id), ['indicador', 'bollinger', 'fibonacci', 'oscilador', 'soportes-resistencias', 'volume-profile', 'mapa-liquidaciones', 'senales']);
    const no = await handleApi(new Request('https://xztraders-socios.netlify.app/api/login', { method: 'POST', body: JSON.stringify({ uid: '2222222', exchange: 'bingx' }) }), ENV, { fetchImpl: fakeBingx(users), now: NOW, ip: '1.2.3.4' });
    assert.equal((await no.json()).code, 'not_registered');
  });

  it('sin las claves de BingX en Netlify, el acceso con BingX queda en espera', async () => {
    const { BINGX_API_KEY, ...env } = ENV;
    const res = await handleApi(new Request('https://xztraders-socios.netlify.app/api/login', { method: 'POST', body: JSON.stringify({ uid: '1111111', exchange: 'bingx' }) }), env, { fetchImpl: fakeBingx(users), now: NOW, ip: '1.2.3.4' });
    assert.deepEqual(await res.json(), { ok: false, code: 'bingx_pending' });
  });
});

// Cada hora (ranking-job.mjs): el volumen de los socios de BingX, para el
// panel de administración (lo pidió el dueño el 29-12-2026).
describe('BingX: volumen de los socios cada hora (syncBingxVolumes)', () => {
  const mapStore = () => {
    const m = new Map();
    return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null), set: async (k, v) => m.set(k, structuredClone(v)) };
  };
  const accounts = (rows) => ({ all: async () => rows });
  const ROWS = [
    { exchange: 'bingx', uid: '1111111', verified: true },
    { exchange: 'bingx', uid: '11 11 111', verified: true }, // el mismo UID con espacios: una vez
    { exchange: 'bingx', uid: '4444444', verified: false }, // sin confirmar: no
    { exchange: 'bingx', uid: '5555555', verified: true, master: true }, // master: no
    { exchange: 'lbank', uid: 'LBA0X', verified: true }, // LBANK: no
    { exchange: 'bingx', uid: 'malo', verified: true }, // UID raro: no
    { exchange: 'bingx', uid: '3333333', verified: true, mail_stage: 'uid' }, // no es invitado tuyo: no (fallaría cada hora)
  ];
  const noSleep = async () => {};

  it('guarda el historial de cada socio confirmado (v1/bingx/bx:<uid>), una vez por UID', async () => {
    const store = mapStore();
    const calls = [];
    const r = await syncBingxVolumes({ env: ENV, accounts: accounts(ROWS), store, fetchImpl: fakeBingx(users, calls), now: NOW, sleep: noSleep });
    assert.deepEqual([r.socios, r.fallos], [1, 0]);
    const saved = store.m.get('v1/bingx/bx:1111111');
    assert.equal(saved.days[today - 2 * DAY_MS], 600_000);
    assert.equal(saved.days[today - 100 * DAY_MS], 500_000);
    assert.ok(calls.every((c) => c.p.uid === '1111111' && c.path.endsWith('/commissionDataList')), 'solo el volumen; nada de relación ni depósitos');
    // La hora siguiente: solo desde ayer (no el año entero otra vez).
    const again = [];
    await syncBingxVolumes({ env: ENV, accounts: accounts(ROWS), store, fetchImpl: fakeBingx(users, again), now: NOW + 3_600_000, sleep: noSleep });
    assert.equal(again.length, 1);
  });

  it('un socio falla: sigue con los demás; sin claves o sin almacén, nada', async () => {
    const store = mapStore();
    const rows = [{ exchange: 'bingx', uid: '1111111', verified: true }, { exchange: 'bingx', uid: '4444444', verified: true }];
    const flaky = fakeBingx(users);
    const fetchImpl = (url, init) => (url.includes('uid=1111111') ? Promise.reject(new Error('BingX caído')) : flaky(url, init));
    const r = await syncBingxVolumes({ env: ENV, accounts: accounts(rows), store, fetchImpl, now: NOW, sleep: noSleep });
    assert.deepEqual([r.socios, r.fallos], [2, 1]);
    assert.ok(store.m.has('v1/bingx/bx:4444444'));
    assert.deepEqual(await syncBingxVolumes({ env: { ...ENV, BINGX_API_KEY: '' }, accounts: accounts(rows), store, now: NOW }), { socios: 0, fallos: 0 });
    assert.deepEqual(await syncBingxVolumes({ env: ENV, accounts: accounts(rows), store: null, now: NOW }), { socios: 0, fallos: 0 });
  });

  it('con un tope de tiempo: los que no caben, para la hora siguiente', async () => {
    let t = 0;
    const r = await syncBingxVolumes({ env: ENV, accounts: accounts([{ exchange: 'bingx', uid: '1111111', verified: true }, { exchange: 'bingx', uid: '4444444', verified: true }]), store: mapStore(), fetchImpl: fakeBingx(users), now: NOW, sleep: noSleep, budgetMs: 10, clock: () => (t += 20) });
    assert.equal(r.sinTiempo, 2);
  });
});
