// Cuando algo de fuera falla (LBANK, BingX, Supabase…): sin conexión, una
// respuesta que no es JSON o un error del servicio. La API nunca se cae, da un
// error claro y lo deja en el registro. También: sesiones manipuladas.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { LBankError, lbankGet } from '../src/lbank.js';
import { BingXError, bingxGet, checkBingxMember } from '../src/bingx.js';
import { createSession, readBearer, readSession } from '../src/session.js';
import { handleApi, resetState } from '../src/handler.js';
import { revenue, resetRevenue } from '../src/revenue.js';
import { track } from '../src/estadisticas.js';
import { clearLogs } from '../src/log.js';

const LB = { apiKey: 'k', secretKey: 's' };
const BX = { apiKey: 'bk', secretKey: 'bs' };
const NOW = Date.UTC(2026, 11, 25, 12);
let lines;
beforeEach(() => {
  resetState();
  resetRevenue();
  clearLogs();
  lines = [];
  for (const k of ['log', 'warn', 'error']) mock.method(console, k, (l) => lines.push(JSON.parse(l)));
});
afterEach(() => mock.restoreAll());

describe('LBANK (lbankGet)', () => {
  it('sin conexión: LBankError «No se pudo conectar»', async () => {
    await assert.rejects(lbankGet('/x', {}, { ...LB, fetchImpl: async () => { throw new TypeError('fetch failed'); } }), (e) => e instanceof LBankError && /No se pudo conectar/.test(e.message));
  });
  it('respuesta que no es JSON (una página de error): LBankError con el estado HTTP', async () => {
    await assert.rejects(lbankGet('/x', {}, { ...LB, fetchImpl: async () => new Response('<html>502</html>', { status: 502 }) }), (e) => e instanceof LBankError && e.status === 502);
  });
  it('error de LBANK (result false): LBankError con su mensaje y código', async () => {
    await assert.rejects(lbankGet('/x', {}, { ...LB, fetchImpl: async () => Response.json({ result: 'false', error_code: 10008, msg: 'Too many requests' }) }), (e) => e instanceof LBankError && /Too many/.test(e.message));
  });
  it('HTTP 500 aunque diga result true: error', async () => {
    await assert.rejects(lbankGet('/x', {}, { ...LB, fetchImpl: async () => Response.json({ result: 'true', error_code: 0, data: [] }, { status: 500 }) }), LBankError);
  });
  it('bien: devuelve data y firma cada petición (sign, timestamp, echostr)', async () => {
    let url;
    const data = await lbankGet('/x', { a: 1, b: null }, { ...LB, fetchImpl: async (u) => ((url = new URL(u)), Response.json({ result: true, error_code: 0, data: [1] })) });
    assert.deepEqual(data, [1]);
    assert.ok(url.searchParams.get('sign'));
    assert.equal(url.searchParams.get('b'), null); // los null no se mandan
  });
});

describe('BingX (bingxGet / checkBingxMember)', () => {
  it('sin conexión, respuesta rota o código de error: BingXError', async () => {
    await assert.rejects(bingxGet('/p', {}, { ...BX, fetchImpl: async () => { throw new Error('ECONNRESET'); } }), (e) => e instanceof BingXError && /ECONNRESET/.test(e.message));
    await assert.rejects(bingxGet('/p', {}, { ...BX, fetchImpl: async () => new Response('nope', { status: 500 }) }), (e) => e instanceof BingXError && e.status === 500);
    await assert.rejects(bingxGet('/p', {}, { ...BX, fetchImpl: async () => Response.json({ code: 100001, msg: 'signature error' }) }), (e) => e instanceof BingXError && e.code === 100001);
  });
  it('firma con la hora de envío, aunque la tarea empezara hace minutos', async () => {
    let sent;
    const antes = Date.now();
    await bingxGet('/p', {}, { ...BX, now: antes - 5 * 60_000, fetchImpl: async (u) => ((sent = Number(new URL(u).searchParams.get('timestamp'))), Response.json({ code: 0, data: {} })) });
    assert.ok(sent >= antes && sent <= Date.now());
  });
  it('un UID que BingX no conoce: no registrado (no es un error)', async () => {
    const r = await checkBingxMember('12345678', BX, async () => Response.json({ code: 100450, msg: 'not found' }), NOW);
    assert.equal(r.ok, false);
  });
  it('si el depósito no se puede comprobar, el socio entra igual (depósito sin comprobar) y queda en el registro', async () => {
    const fetchImpl = async (u) => {
      const p = new URL(u).pathname;
      if (p.includes('inviteRelationCheck')) return Response.json({ code: 0, data: { inviteResult: true, directInvitation: true, registerDateTime: NOW - 864e5, deposit: true, balanceVolume: '0' } });
      if (p.includes('depositDetailList')) return new Response('fallo', { status: 500 });
      return Response.json({ code: 0, data: { list: [] } });
    };
    const r = await checkBingxMember('12345678', { ...BX, requireDirect: true }, fetchImpl, NOW);
    assert.equal(r.ok, true);
    assert.equal(r.stats.deposit.ok, null);
    assert.ok(lines.some((l) => l.evento === 'bingx_deposito_sin_comprobar'));
  });
});

describe('sesión', () => {
  const SECRET = 'x'.repeat(40);
  it('caducada, con otra firma, manipulada o basura: null', () => {
    const t = createSession({ uid: 'LBA1' }, SECRET, NOW, 1);
    assert.equal(readSession(t, SECRET, NOW + 2 * 3_600_000), null);
    assert.equal(readSession(t, 'y'.repeat(40), NOW), null);
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ uid: 'LBA1', adm: 1, exp: NOW + 1e9 })).toString('base64url');
    assert.equal(readSession(`${forged}.${sig}`, SECRET, NOW), null);
    assert.equal(readSession('no.vale', SECRET, NOW), null);
    assert.equal(readSession('', SECRET, NOW), null);
    assert.equal(readSession(null, SECRET, NOW), null);
    assert.ok(readSession(`${body}.${sig}`, SECRET, NOW));
  });
  it('solo «Bearer <token>» en la cabecera', () => {
    const r = (v) => readBearer(new Request('https://x', { headers: v ? { Authorization: v } : {} }));
    assert.equal(r('Bearer abc.def'), 'abc.def');
    assert.ok(!r('Basic abc'));
    assert.ok(!r(null));
  });
  it('/api/me con un token manipulado: sin sesión', async () => {
    const t = createSession({ uid: 'LBA1', acc: 'a' }, SECRET, NOW, 1);
    const bad = `${t.slice(0, -2)}xx`;
    const r = await handleApi(new Request('https://x.test/api/me', { headers: { Authorization: `Bearer ${bad}` } }), { SESSION_SECRET: SECRET, LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' }, { now: NOW });
    assert.deepEqual(await r.json(), { ok: false, code: 'no_session' });
  });
});

describe('revenue con fallos parciales', () => {
  const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' };
  const ok = (data) => Response.json({ result: 'true', error_code: 0, data });
  it('si LBANK no da el equipo: error «equipo» y no inventa cifras', async () => {
    const r = await revenue({ env: ENV, periodo: '7', now: NOW, sleep: async () => {}, fetchImpl: async () => new Response('x', { status: 500 }) });
    assert.ok(r.lbank.errores.some((e) => e.startsWith('equipo')));
    assert.equal(r.total.completo, false);
  });
  it('si falla el volumen pero no la comisión: da la comisión y avisa del volumen', async () => {
    const fetchImpl = async (u) => {
      const p = new URL(u).pathname;
      if (p.endsWith('apiKeyToUid')) return ok({ openId: 'LBA0OWNER' });
      if (p.endsWith('team/list')) return ok([{ openId: 'LBA0D', directInvitation: true }]);
      if (p.endsWith('trade_with_deduction')) return Response.json({ result: 'false', error_code: 1, msg: 'caído' });
      if (p.endsWith('stats/symbol/list')) return ok([{ usdtAmount: '2.5' }]);
      return ok([]);
    };
    const r = await revenue({ env: ENV, periodo: '7', now: NOW, sleep: async () => {}, fetchImpl });
    assert.equal(r.lbank.comision, 2.5);
    assert.ok(r.lbank.errores.some((e) => e.startsWith('volumen')));
  });
  it('si falla la comisión: null (nunca 0 falso)', async () => {
    const fetchImpl = async (u) => {
      const p = new URL(u).pathname;
      if (p.endsWith('apiKeyToUid')) return ok({ openId: 'LBA0OWNER' });
      if (p.endsWith('team/list')) return ok([]);
      if (p.endsWith('stats/symbol/list')) return new Response('x', { status: 500 });
      return ok([]);
    };
    const r = await revenue({ env: ENV, periodo: '7', now: NOW, sleep: async () => {}, fetchImpl });
    assert.equal(r.lbank.comision, null);
    assert.ok(r.lbank.errores.some((e) => e.startsWith('comisión')));
  });
  it('hoy: si falla lo pendiente de cobrar, comisión null', async () => {
    const fetchImpl = async (u) => {
      const p = new URL(u).pathname;
      if (p.endsWith('apiKeyToUid')) return ok({ openId: 'LBA0OWNER' });
      if (p.endsWith('team/list')) return ok([]);
      if (p.endsWith('unsettled')) return new Response('x', { status: 500 });
      return ok([]);
    };
    const r = await revenue({ env: ENV, periodo: 'hoy', now: NOW, sleep: async () => {}, fetchImpl });
    assert.equal(r.lbank.comision, null);
  });
});

describe('contadores', () => {
  it('si Supabase falla al sumar: no rompe la petición y queda un aviso', async () => {
    await track({ add: async () => { throw new Error('HTTP 500'); } }, { visitas: 1 }, NOW);
    assert.ok(lines.some((l) => l.evento === 'estadisticas_fallo' && l.nivel === 'aviso'));
  });
  it('sin nada que sumar, ni llama', async () => {
    let n = 0;
    await track({ add: async () => n++ }, {}, NOW);
    await track(null, { a: 1 }, NOW);
    assert.equal(n, 0);
  });
});
