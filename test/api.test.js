import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { DAY_MS, dayStart, monthStarts, summarize, syncHistory, weekStart } from '../src/history.js';
import { buildSign } from '../src/lbank.js';
import { parseUid } from '../src/member.js';
import { createSession, readBearer, readSession } from '../src/session.js';
import { networkOf } from '../src/limits.js';
import { academiaForMembers } from '../src/academia.js';
import { BENEFITS, EXAMPLE_VOLUME, TIERS, buildProfile, tierForVolume } from '../src/tiers.js';

const ENV = {
  LBANK_API_KEY: 'test-api-key',
  LBANK_API_SECRET: 'test-secret',
  SESSION_SECRET: 'x'.repeat(40),
  ALLOWED_ORIGINS: 'https://socios.xztraders.com',
  URL_INDICADOR: 'https://example.com/indicador',
  URL_MENTORIA: 'https://example.com/mentoria',
};

// 15 de octubre de 2026 a las 12:00 UTC. LBANK cuenta los días en UTC+8:
// cada día empieza a las 16:00 UTC del anterior.
const NOW = Date.UTC(2026, 9, 15, 12);
const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8; // inicio del día de LBANK
const OCT_1 = day(2026, 10, 1);
const SEP_1 = day(2026, 9, 1);

// Simula la API de LBANK. `users[uid]`: { since, futures: { [día]: volumen },
// other: { [día]: volumen } (tradeType 2), direct, deposit (solo el día del
// depósito, como LBANK), totalDeposit, spot y futuresBalance (saldo en USDT),
// recent (lista de /money/detail/list), failMoney (LBANK falla en money/*) }.
function fakeLBank(users, calls = []) {
  return async (url) => {
    const u = new URL(url);
    const params = Object.fromEntries(u.searchParams);
    calls.push({ path: u.pathname, params });
    const user = users[params.openId || params.numOpenId];
    let data;
    if (u.pathname.endsWith('/invite/user/info')) {
      data = user
        ? { openId: params.openId, inviteResult: true, directInvitation: user.direct ?? true, createTime: user.since, deposit: user.deposit ?? true, currencyTotalFeeAmt: String(user.spot ?? 0), contractTotalFeeAmt: String(user.futuresBalance ?? 0) }
        : { inviteResult: false };
    } else if (u.pathname.includes('/money/') && user?.failMoney) {
      return Response.json({ result: 'false', msg: 'System error', error_code: 10000 });
    } else if (u.pathname.endsWith('/money/detail/list')) {
      data = user?.recent ?? [];
    } else if (u.pathname.endsWith('/money/net/deposit/total')) {
      // Por defecto, 500 USDT depositados (0 si se indica deposit: false).
      const total = user?.totalDeposit ?? (user?.deposit === false ? 0 : 500);
      data = { totalDeposit: String(total), totalWithdraw: '0', netDeposit: String(total) };
    } else if (u.pathname.endsWith('/future/tradePageNew')) {
      // Operaciones de hoy (user.fills); user.failFills: LBANK falla.
      if (user?.failFills) return Response.json({ result: 'false', msg: 'System error', error_code: 10000 });
      const size = Number(params.pageSize) || 20;
      const all = user?.fills ?? [];
      const from = (Number(params.pageNo) - 1) * size;
      data = { hasNext: from + size < all.length, resultList: all.slice(from, from + size) };
    } else if (u.pathname.endsWith('/future/tradeTotalNew')) {
      // user.paid: parte de la comisión pagada de verdad (sin bonos ni cupones).
      data = Number(params.startTime) < dayStart(Number(params.endTime))
        ? { turnover: '1000', fee: user?.paid === undefined ? '0' : '10', payFee: user?.paid === undefined ? '0' : String(10 * user.paid) }
        : { turnover: String(user?.hourly ?? 0), fee: '0' };
    } else if (u.pathname.endsWith('/trade/user')) {
      const start = Number(params.startTime);
      const end = Number(params.endTime);
      if (!params.tradeType || !start || !end) {
        return Response.json({ result: 'false', msg: 'Parameter can not be null', error_code: 10001 });
      }
      if (end - start > 91 * DAY_MS) {
        return Response.json({ result: 'false', msg: '查询日期超出限制范围', error_code: 71400 });
      }
      // Un registro por día del tramo, como LBANK.
      const series = (params.tradeType === '1' ? user?.futures : params.tradeType === '2' ? user?.other : null) || {};
      data = [];
      for (let d = dayStart(start); d <= end; d += DAY_MS) {
        data.push({ openId: params.openId, statsDate: d, tradeAmt: String(series[d] ?? 0), feeAmt: '0' });
      }
    }
    return Response.json({ result: 'true', error_code: 0, data, ts: 1 });
  };
}

function memoryStore() {
  const map = new Map();
  return { map, get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : null), set: async (k, v) => map.set(k, structuredClone(v)) };
}

function request(path, { method = 'GET', body, token, origin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;
  return new Request(`https://xztraders-socios.netlify.app${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function login(uid, users, { env = ENV, ip = '1.1.1.1', calls, now = NOW, store = null, limitStore = null } = {}) {
  const res = await handleApi(request('/api/login', { method: 'POST', body: { uid } }), env, {
    fetchImpl: fakeLBank(users, calls),
    ip,
    now,
    store,
    limitStore,
  });
  return { res, status: res.status, body: await res.json() };
}

describe('LBANK', () => {
  it('la firma coincide con el conector oficial de Python', () => {
    const sign = buildSign(
      {
        openId: 'LBA0001001',
        api_key: 'test-api-key',
        timestamp: '1721305060631',
        signature_method: 'HmacSHA256',
        echostr: 'P3LHfw6tUIYWc8R2VQNy0ilKmdg5pjhbxC7',
      },
      'test-secret'
    );
    assert.equal(sign, 'b47f325941518fdaaae330e9fab673930b10ce5450f1977954de888662464b6e');
  });

  it('parseUid acepta LBA o numérico y rechaza basura', () => {
    assert.deepEqual(parseUid(' lba32323 '), { openId: 'LBA32323' });
    assert.deepEqual(parseUid('6537377207'), { numOpenId: '6537377207' });
    for (const bad of ['', 'hola', 'LBA', '12', 'LBA32323&x=1', null, undefined, { a: 1 }]) {
      assert.equal(parseUid(bad), null, String(bad));
    }
  });

  it('días y meses según el calendario de LBANK (UTC+8)', () => {
    assert.deepEqual(monthStarts(NOW), { current: OCT_1, previous: SEP_1 });
    assert.equal(dayStart(Date.UTC(2026, 9, 15, 16, 30)), day(2026, 10, 16)); // 00:30 del 16 en China
    assert.equal(monthStarts(Date.UTC(2026, 9, 31, 17)).current, day(2026, 11, 1));
    assert.equal(monthStarts(Date.UTC(2027, 0, 3)).previous, day(2026, 12, 1));
  });
});

describe('historial', () => {
  it('semana de lunes a domingo en hora de China', () => {
    // 15 de octubre de 2026 (jueves) → semana desde el lunes 12.
    assert.equal(weekStart(NOW), day(2026, 10, 12));
    const s = summarize({ [day(2026, 10, 11)]: 5, [day(2026, 10, 12)]: 7, [day(2026, 10, 15)]: 3 }, NOW);
    assert.equal(s.week, 10);
  });

  it('summarize: total, mes, mes anterior y cada día del mes', () => {
    const s = summarize({ [day(2026, 8, 20)]: 5, [day(2026, 9, 30)]: 10, [OCT_1]: 20, [day(2026, 10, 15)]: 7.5 }, NOW);
    assert.equal(s.lifetime, 42.5);
    assert.equal(s.month, 27.5);
    assert.equal(s.previousMonth, 10);
    assert.equal(s.monthDays.length, 31);
    assert.equal(s.monthDays[0], 20);
    assert.equal(s.monthDays[14], 7.5);
  });

  it('pide el historial en tramos de 90 días y sigue donde lo dejó', async () => {
    const since = day(2025, 1, 10); // ~643 días: 8 tramos
    const users = { LBAOLD: { since, futures: { [day(2025, 2, 1)]: 1000, [day(2026, 10, 2)]: 500 } } };
    const store = memoryStore();
    const calls = [];
    const fetchImpl = fakeLBank(users, calls);
    const run = () =>
      syncHistory({
        uid: 'LBAOLD',
        since,
        now: NOW,
        store,
        fetchDays: async (startTime, endTime) => {
          const r = await fetchImpl(`https://x/affiliate-api/v2/trade/user?openId=LBAOLD&tradeType=1&startTime=${startTime}&endTime=${endTime}`);
          const body = await r.json();
          assert.equal(body.result, 'true', body.msg);
          return body.data;
        },
      });

    let h = await run();
    assert.equal(h.complete, false);
    assert.equal(calls.length, 3);
    while (!(h = await run()).complete);
    assert.equal(calls.length, 8);
    assert.equal(summarize(h.days, NOW).lifetime, 1500);
    // Con el historial guardado, solo se piden ayer y hoy.
    calls.length = 0;
    await run();
    assert.equal(calls.length, 1);
    assert.equal(Number(calls[0].params.startTime), dayStart(NOW) - DAY_MS);
  });
});

describe('niveles', () => {
  it('tierForVolume (volumen acumulado)', () => {
    assert.equal(tierForVolume(0).id, 'socio');
    assert.equal(tierForVolume(99_999.99).id, 'socio');
    assert.equal(tierForVolume(100_000).id, 'bronce');
    assert.equal(tierForVolume(9_999_999).id, 'oro');
    assert.equal(tierForVolume(10_000_000).id, 'esmeralda');
    assert.equal(tierForVolume(49_999_999).id, 'esmeralda');
    assert.equal(tierForVolume(50_000_000).id, 'platino');
    assert.equal(tierForVolume(999_999).id, 'bronce');
    assert.equal(tierForVolume(1_000_000).id, 'plata');
    assert.equal(tierForVolume(300_000_000).id, 'elite');
    assert.equal(tierForVolume(1_000_000_000).id, 'leyenda');
  });

  it('desde Plata (1M) cada nivel pide al menos el doble que el anterior', () => {
    const from = TIERS.findIndex((t) => t.id === 'plata');
    assert.equal(TIERS[from].min, 1_000_000);
    for (let i = from + 1; i < TIERS.length; i++) assert.ok(TIERS[i].min >= TIERS[i - 1].min * 2, TIERS[i].id);
  });

  it('cada ventaja pertenece a un nivel que existe', () => {
    for (const b of BENEFITS) assert.ok(TIERS.some((t) => t.id === b.tier), b.id);
  });

  it('ejemplo: 100 USDT a 52x = 10.400 USDT de volumen', () => {
    assert.equal(EXAMPLE_VOLUME, 10_400);
  });

  for (const page of ['index.html']) {
    it(`${page} muestra los mismos niveles que src/tiers.js`, () => {
      const html = readFileSync(new URL(`../${page}`, import.meta.url), 'utf8');
      const tiers = [...html.matchAll(/data-tier="([a-z-]+)" data-min="(\d+)"/g)].map((m) => ({ id: m[1], min: Number(m[2]) }));
      // La portada ya no enseña los niveles (ahora va la academia); si vuelven, deben coincidir.
      if (page === 'index.html' && !tiers.length) return;
      assert.deepEqual(tiers, TIERS.map(({ id, min }) => ({ id, min })));
      const goals = [...html.matchAll(/data-goal="([a-z0-9-]+)" data-min="(\d+)" data-prize="(\d+)"/g)].map((m) => ({ id: m[1], min: Number(m[2]), prize: Number(m[3]) }));
      // La portada no enseña los premios del mes (desactivados en la web).
      assert.deepEqual(goals, []);
    });
  }

  it('la portada no anuncia premios, torneo ni reto', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.ok(!/torneo|premio|reto 7|data-reto-|data-month-max/i.test(html), 'la portada no debe anunciar premios (desactivados)');
  });

  it('panel: nivel por volumen acumulado', () => {
    const stats = { since: day(2026, 9, 10), lifetime: 120_000, month: 12_000, previousMonth: 18_000, monthDays: [], complete: true };
    const profile = buildProfile({ uid: 'LBA1', at: NOW, stats }, ENV);
    assert.equal(profile.tier.id, 'bronce');
    assert.deepEqual(profile.next, { id: 'plata', name: 'Plata', min: 1_000_000, left: 880_000, trades: 85 });
    assert.equal(profile.progress, 2.22); // (120k − 100k) / (1M − 100k)
    assert.equal(profile.volume.month, 12_000);
    assert.equal(profile.volume.lifetime, 120_000);
    assert.equal(profile.since, day(2026, 9, 10));
    assert.deepEqual(profile.tiers.map((t) => t.id), TIERS.map((t) => t.id));
    assert.deepEqual(profile.tiers.slice(1, 3), [
      { id: 'bronce', name: 'Bronce', min: 100_000, reached: true },
      { id: 'plata', name: 'Plata', min: 1_000_000, reached: false, left: 880_000, trades: 85 },
    ]);
  });

  it('el perfil lleva el rango de trader (Hierro V … Leyenda) por el volumen acumulado', () => {
    assert.equal(buildProfile({ uid: 'LBA1', stats: { lifetime: 0 } }, ENV).rango, null);
    assert.deepEqual(buildProfile({ uid: 'LBA1', stats: { lifetime: 150_000 } }, ENV).rango, { nivel: 'bronce', nombre: 'Bronce V', siguiente: { nombre: 'Bronce IV', faltan: 100_000 } });
    assert.deepEqual(buildProfile({ uid: 'LBA1', stats: { lifetime: 60e6 } }, ENV).rango, { nivel: 'platino', nombre: 'Platino IV', siguiente: { nombre: 'Platino III', faltan: 10e6 } });
    assert.equal(buildProfile({ uid: 'LBA1', stats: { lifetime: 2e9 } }, ENV).rango.siguiente, null);
  });
  it('el perfil ya no trae premios del mes, torneo ni reto', () => {
    const p = buildProfile({ uid: 'LBA1', stats: { lifetime: 60e6, month: 35e6, previousMonth: 6e6 } }, ENV);
    assert.equal(p.goals, undefined);
    assert.equal(p.reto, undefined);
    assert.equal(p.prizes, undefined);
  });

  it('indicadores: los 8, de todos los socios con depósito y su primera operación de futuros (sin nivel)', () => {
    const ids = ['indicador', 'bollinger', 'fibonacci', 'oscilador', 'soportes-resistencias', 'volume-profile', 'mapa-liquidaciones', 'senales'];
    assert.deepEqual(BENEFITS.filter((b) => b.category === 'indicador').map((b) => [b.id, b.tier]), ids.map((id) => [id, 'socio']));
    const ind = (stats) => buildProfile({ uid: 'LBA1', stats }, ENV).benefits.filter((b) => b.category === 'indicador');
    // Con depósito y una operación (cualquier volumen): todos, con su enlace.
    const open = ind({ lifetime: 10_400, deposit: { ok: true, amount: 100 } });
    assert.ok(open.every((b) => b.unlocked && b.url));
    assert.equal(open.find((b) => b.id === 'senales').url, 'https://es.tradingview.com/script/v5SOXPAv/');
    assert.equal(open.find((b) => b.id === 'mapa-liquidaciones').url, 'https://es.tradingview.com/script/8Cth9WV5/');
    assert.equal(open.find((b) => b.id === 'volume-profile').cta, 'Abrir en TradingView');
    // Con depósito y sin operar: bloqueados, sin enlace, a falta de la primera operación.
    const noTrade = ind({ lifetime: 0, deposit: { ok: true, amount: 100 } });
    assert.ok(noTrade.every((b) => !b.unlocked && b.needsTrade && !b.url && !b.needsDeposit));
    // Operando sin el depósito mínimo: bloqueados, a falta del depósito.
    const noDeposit = ind({ lifetime: 500_000, deposit: { ok: false, amount: 20 } });
    assert.ok(noDeposit.every((b) => !b.unlocked && b.needsDeposit && !b.url && !b.needsTrade));
  });

  it('solo da enlaces de las ventajas desbloqueadas', () => {
    const at100M = () => Object.fromEntries(buildProfile({ uid: 'LBA1', stats: { lifetime: 100_000_000 } }, ENV).benefits.map((b) => [b.id, b]));
    const profile = buildProfile({ uid: 'LBA1', stats: { lifetime: 50_600_000 } }, ENV);
    const byId = Object.fromEntries(profile.benefits.map((b) => [b.id, b]));
    assert.equal(byId.indicador.url, ENV.URL_INDICADOR);
    assert.equal(byId.mentoria.unlocked, false); // Diamante
    assert.equal(byId.mentoria.url, undefined);
    assert.equal(at100M().mentoria.url, ENV.URL_MENTORIA);
  });

  it('Hierro tiene el grupo VIP y los indicadores; el resto de ventajas va por nivel', () => {
    assert.deepEqual(BENEFITS.filter((b) => b.tier === 'socio' && !b.category).map((b) => b.id), ['grupo-vip']);
    assert.deepEqual(BENEFITS.filter((b) => b.tier !== 'socio').map((b) => [b.id, b.tier]), [['mentoria', 'diamante'], ['grupo-privado', 'elite'], ['linea-directa', 'maestro'], ['viaje', 'leyenda']]);
  });

  it('el grupo VIP se abre con el depósito mínimo, sin volumen', () => {
    const vip = buildProfile({ uid: 'LBA1', stats: { lifetime: 0, deposit: { ok: true, amount: 100 } } }, ENV).benefits.find((b) => b.id === 'grupo-vip');
    assert.equal(vip.unlocked, true);
    assert.equal(vip.url, 'https://t.me/xztraders_aibot'); // sin URL_GRUPO_VIP → bot
    const locked = buildProfile({ uid: 'LBA1', stats: { lifetime: 0, deposit: { ok: false, amount: 20 } } }, ENV);
    assert.equal(locked.deposited, false);
    assert.equal(locked.benefits.find((b) => b.id === 'grupo-vip').unlocked, false);
    // Sesiones antiguas (solo `deposited`) y sin dato de LBANK (null): no se bloquea por un fallo.
    assert.equal(buildProfile({ uid: 'LBA1', stats: { deposited: false } }, ENV).deposited, false);
    assert.equal(buildProfile({ uid: 'LBA1', stats: { deposit: { ok: null, amount: null } } }, ENV).deposited, true);
  });

  it('el Indicador JAPONÉS, las Bandas de Bollinger y el Fibonacci, con su enlace de TradingView', () => {
    const at = (id, deposit, lifetime = 10_400) => buildProfile({ uid: 'LBA1', stats: { lifetime, deposit } }, {}).benefits.find((b) => b.id === id);
    assert.equal(at('bollinger', { ok: true, amount: 100 }).url, 'https://es.tradingview.com/script/sotiocT3/');
    assert.equal(at('fibonacci', { ok: true, amount: 100 }).url, 'https://es.tradingview.com/script/iMc5lpBV/');
    assert.equal(at('indicador', { ok: true, amount: 100 }).unlocked, true);
    assert.equal(at('indicador', { ok: true, amount: 100 }).url, 'https://es.tradingview.com/script/stIGX5O9/');
    assert.equal(at('indicador', { ok: true, amount: 100 }, 0).url, undefined);
    assert.equal(at('indicador', { ok: false, amount: 0 }).unlocked, false);
    assert.equal(at('indicador', { ok: false, amount: 0 }).url, undefined);
  });

  it('Élite da el enlace del Grupo Privado solo al desbloquearlo', () => {
    const at = (lifetime) => buildProfile({ uid: 'LBA1', stats: { lifetime } }, ENV).benefits.find((b) => b.id === 'grupo-privado');
    assert.equal(at(249_999_999).url, undefined);
    assert.equal(at(250_000_000).url, 'https://t.me/+juhS3AVbSxtmZGU0');
  });

  it('ya no hay mentoría grupal, soporte prioritario ni pack', () => {
    assert.equal(BENEFITS.some((b) => ['mentoria-grupal', 'soporte-prioritario', 'pack'].includes(b.id)), false);
  });

  it('los nombres de nivel llevan XZ', () => {
    assert.deepEqual(TIERS.map((t) => t.name), ['Hierro', 'Bronce', 'Plata', 'Oro', 'Esmeralda', 'Platino', 'Diamante', 'Élite', 'Maestro', 'Leyenda']);
  });

  it('nivel más alto: sin siguiente y 100 %', () => {
    const profile = buildProfile({ uid: 'LBA1', stats: { lifetime: 1.2e9, month: 2e6 } }, ENV);
    assert.equal(profile.tier.id, 'leyenda');
    assert.equal(profile.next, null);
    assert.equal(profile.progress, 100);
  });

  it('ignora enlaces que no son https', () => {
    const profile = buildProfile({ uid: 'LBA1', stats: { lifetime: 10_400 } }, { URL_OSCILADOR: 'javascript:alert(1)' });
    assert.equal(profile.benefits.find((b) => b.id === 'oscilador').url, 'https://es.tradingview.com/script/1eGHEyv3/');
  });
});

describe('sesión', () => {
  it('firma, lee y caduca', () => {
    const token = createSession({ uid: 'LBA1' }, ENV.SESSION_SECRET, NOW, 1);
    assert.equal(readSession(token, ENV.SESSION_SECRET, NOW).uid, 'LBA1');
    assert.equal(readSession(token, ENV.SESSION_SECRET, NOW + 3_600_001), null);
    assert.equal(readSession(token, 'y'.repeat(40), NOW), null);
  });

  it('rechaza una sesión manipulada', () => {
    const token = createSession({ uid: 'LBA1', stats: { lifetime: 0 } }, ENV.SESSION_SECRET, NOW);
    const [, mac] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ uid: 'LBA1', stats: { lifetime: 9e9 }, exp: NOW + 1e9 })).toString('base64url');
    assert.equal(readSession(`${forged}.${mac}`, ENV.SESSION_SECRET, NOW), null);
  });
});

describe('/api', () => {
  beforeEach(() => resetState());

  const users = {
    // 100.000 en septiembre + 12.000 en octubre = 112.000 acumulado → Bronce.
    LBA000BRONZE: { since: day(2026, 9, 10), futures: { [day(2026, 9, 20)]: 100_000, [day(2026, 10, 3)]: 12_000 } },
    LBA000NEW: { since: day(2026, 10, 14), deposit: false },
    // 130.000 de futuros y 900.000 de otro tipo (tradeType 2).
    LBA000MIX: { since: day(2026, 10, 1), futures: { [day(2026, 10, 5)]: 130_000 }, other: { [day(2026, 10, 6)]: 900_000 } },
    LBA000SUB: { since: day(2026, 10, 1), futures: { [day(2026, 10, 5)]: 60e6 }, direct: false },
  };

  it('entra, abre sesión y da nivel y volumen', async () => {
    const calls = [];
    const { status, body } = await login('LBA000BRONZE', users, { calls });
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    const p = body.profile;
    assert.equal(p.uid, 'LBA000BRONZE');
    assert.equal(p.tier.id, 'bronce');
    assert.equal(p.volume.lifetime, 112_000);
    assert.equal(p.volume.month, 12_000);
    assert.equal(p.volume.previousMonth, 100_000);
    assert.equal(p.volume.monthDays[2], 12_000);
    assert.equal(p.since, day(2026, 9, 10));
    assert.equal(p.checkedAt, NOW);
    assert.equal(readSession(body.token, ENV.SESSION_SECRET, NOW).stats.lifetime, 112_000);
    assert.equal(readSession(body.token, ENV.SESSION_SECRET, NOW).stats.rango, 'Bronce V', 'el rango va en la sesión (menú)');
    // Registro + un tramo (del 10 de septiembre a hoy, menos de 90 días).
    assert.deepEqual(
      calls.map((c) => [c.path.split('/').pop(), c.params.tradeType, c.params.startTime]),
      [
        ['info', undefined, undefined],
        ['user', '1', String(day(2026, 9, 10))],
        ['tradePageNew', undefined, String(dayStart(NOW))],
        ['tradeTotalNew', undefined, String(dayStart(NOW) - 62 * DAY_MS)],
        ['total', undefined, undefined],
      ]
    );
  });

  it('suma el volumen de hoy con las operaciones sueltas (trade/user solo llega hasta ayer)', async () => {
    const today = dayStart(NOW);
    const fills = [{ turnover: 300.5, fee: '0.18', feecurrency: 'USDT' }, { turnover: 199.5, fee: '0.12', feecurrency: 'USDT' }];
    const u = { LBA0TODAY: { since: day(2026, 9, 10), futures: { [day(2026, 10, 3)]: 12_000 }, fills } };
    const { body } = await login('LBA0TODAY', u);
    assert.equal(body.profile.volume.month, 12_500);
    assert.equal(body.profile.volume.monthDays[Math.round((today - OCT_1) / DAY_MS)], 500);
    // Muchas operaciones (más de 3 páginas): vale el resumen por horas si es mayor.
    resetState();
    const many = Array.from({ length: 350 }, () => ({ turnover: 10, fee: '0.006', feecurrency: 'USDT' }));
    const big = await login('LBA0MANY', { LBA0MANY: { since: day(2026, 9, 10), fills: many, hourly: 9_000 } });
    assert.equal(big.body.profile.volume.month, 9_000);
    // Si LBANK falla en las operaciones, entra igual con el historial.
    resetState();
    const failed = await login('LBA0FAIL', { LBA0FAIL: { since: day(2026, 9, 10), futures: { [day(2026, 10, 3)]: 12_000 }, failFills: true } });
    assert.equal(failed.body.ok, true);
    assert.equal(failed.body.profile.volume.month, 12_000);
  });

  describe('hueco de medianoche: el volumen de ayer no desaparece mientras trade/user no lo trae', () => {
    // Día D de LBANK (7 de diciembre en UTC+8): 23:55 en China = 15:55 UTC.
    const D = day(2026, 12, 7);
    const ANTES = D + DAY_MS - 5 * 60_000; // 23:55 en China (16:55 en España)
    const DESPUES = D + DAY_MS + 10 * 60_000; // 00:10 del día siguiente (17:10 en España)
    const fills = [{ turnover: 300, fee: '0.18', feecurrency: 'USDT' }, { turnover: 200, fee: '0.12', feecurrency: 'USDT' }];
    const base = { since: day(2026, 11, 20), futures: { [day(2026, 12, 3)]: 10_000 } };
    const idx = (now, d) => Math.round((d - monthStarts(now).current) / DAY_MS);

    it('a las 00:10 de China, ayer sigue contando con lo último que se vio (sin más llamadas a LBANK)', async () => {
      const store = memoryStore();
      const antes = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills } }, { now: ANTES, store })).body.profile;
      assert.equal(antes.volume.lifetime, 10_500);
      resetState();
      const calls = [];
      // Ya es el día siguiente: trade/user aún no trae D y las operaciones de hoy están vacías.
      const p = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills: [] } }, { now: DESPUES, store, calls })).body.profile;
      assert.equal(p.volume.lifetime, 10_500, 'el total no baja');
      assert.equal(p.volume.month, 10_500);
      assert.equal(p.volume.monthDays[idx(DESPUES, D)], 500);
      // Su comisión también: el cashback de ayer no desaparece.
      const ayer = p.cashback.days.find((x) => x.date === D);
      assert.ok(ayer && ayer.cashback > 0, 'el cashback de ayer sigue');
      assert.equal(calls.filter((c) => c.path.endsWith('/future/tradePageNew')).length, 1, 'solo las de hoy');
    });

    it('en cuanto trade/user trae el día cerrado, manda él (aunque sea distinto)', async () => {
      const store = memoryStore();
      await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills } }, { now: ANTES, store });
      resetState();
      const cerrado = { ...base, futures: { ...base.futures, [D]: 480 }, fills: [] };
      const p = (await login('LBA0NOCHE', { LBA0NOCHE: cerrado }, { now: DESPUES + 40 * 60_000, store })).body.profile;
      assert.equal(p.volume.monthDays[idx(DESPUES, D)], 480);
      assert.equal(p.volume.lifetime, 10_480);
    });

    it('solo vale para ayer: dos días después, lo guardado no cuenta', async () => {
      const store = memoryStore();
      await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills } }, { now: ANTES, store });
      resetState();
      const p = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills: [] } }, { now: DESPUES + DAY_MS, store })).body.profile;
      assert.equal(p.volume.lifetime, 10_000);
    });

    it('si LBANK falla en las operaciones de hoy, no borra lo guardado de ayer', async () => {
      const store = memoryStore();
      await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills } }, { now: ANTES, store });
      resetState();
      const p = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, failFills: true } }, { now: DESPUES, store })).body.profile;
      assert.equal(p.volume.lifetime, 10_500);
      resetState();
      const otra = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills: [] } }, { now: DESPUES + 20 * 60_000, store })).body.profile;
      assert.equal(otra.volume.lifetime, 10_500);
    });

    it('cada socio con lo suyo: lo guardado de uno no sirve a otro', async () => {
      const store = memoryStore();
      await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills } }, { now: ANTES, store });
      resetState();
      const otro = (await login('LBA0OTRO', { LBA0OTRO: { ...base, fills: [] } }, { now: DESPUES, store })).body.profile;
      assert.equal(otro.volume.lifetime, 10_000);
    });

    it('sin almacén, o si el almacén falla, entra igual (como antes)', async () => {
      const sin = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills: [] } }, { now: DESPUES })).body;
      assert.equal(sin.ok, true);
      assert.equal(sin.profile.volume.lifetime, 10_000);
      resetState();
      const roto = memoryStore();
      const get = roto.get;
      roto.get = async (k) => { if (k.startsWith('v1/hoy/')) throw new Error('blobs caído'); return get(k); };
      roto.set = async (k, v) => { if (k.startsWith('v1/hoy/')) throw new Error('blobs caído'); roto.map.set(k, structuredClone(v)); };
      const r = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills } }, { now: ANTES, store: roto })).body;
      assert.equal(r.ok, true);
      assert.equal(r.profile.volume.lifetime, 10_500);
    });

    it('lo guardado roto o raro (fecha mala, volumen negativo o texto) no cuenta', async () => {
      for (const bad of [{ date: 'x', volume: 500 }, { date: D, volume: -5 }, { date: D, volume: 'mucho' }, 'basura', null]) {
        resetState();
        const store = memoryStore();
        await store.set('v1/hoy/LBA0NOCHE', bad);
        const p = (await login('LBA0NOCHE', { LBA0NOCHE: { ...base, fills: [] } }, { now: DESPUES, store })).body.profile;
        assert.equal(p.volume.lifetime, 10_000, JSON.stringify(bad));
      }
    });
  });

  it('cashback a la baja: solo sobre la comisión pagada de verdad (sin bonos)', async () => {
    const now = Date.UTC(2026, 11, 15, 12); // con el cashback ya empezado (CASHBACK.start)
    const fills = [{ turnover: 1000, fee: '0.6', feecurrency: 'USDT' }];
    const { body } = await login('LBA0BONUS', { LBA0BONUS: { since: day(2026, 11, 1), fills, paid: 0.5 } }, { now });
    const today = body.profile.cashback.days.find((x) => x.date === dayStart(now));
    // Hoy: 0,6 de comisión, la mitad con bono → 0,3 × 10 %.
    assert.equal(today.cashback, 0.03);
  });

  it('un registrado sin depósito es Hierro con todo bloqueado y sin enlaces', async () => {
    const { body } = await login('LBA000NEW', users);
    assert.equal(body.profile.tier.id, 'socio');
    assert.equal(body.profile.volume.lifetime, 0);
    assert.equal(body.profile.deposited, false);
    assert.deepEqual(body.profile.deposit, { ok: false, amount: 0, min: 100 });
    const vip = body.profile.benefits.find((b) => b.id === 'grupo-vip');
    assert.equal(vip.unlocked, false);
    assert.equal(vip.needsDeposit, true);
    assert.ok(body.profile.benefits.every((b) => !b.unlocked && !b.url));
    assert.equal(body.profile.tasks[0].id, 'deposito');
    assert.equal(body.profile.tasks[0].done, false);
  });

  it('sin el depósito mínimo, la academia y el mapa de liquidaciones dicen no_deposit', async () => {
    const { body } = await login('LBA000NEW', users);
    for (const path of ['/api/academia', '/api/mercado/mapa']) {
      const res = await handleApi(request(path, { token: body.token }), ENV, { now: NOW + 60_000 });
      assert.deepEqual(await res.json(), { ok: false, code: 'no_deposit' }, path);
    }
  });

  it('con 100 USDT o más depositados se desbloquea; con menos, no', async () => {
    const usuarios = {
      LBAPOCO: { since: day(2026, 9, 1), deposit: false, totalDeposit: 60, futures: { [day(2026, 9, 20)]: 200_000 } },
      LBAJUSTO: { since: day(2026, 9, 1), deposit: false, totalDeposit: 100, futures: { [day(2026, 9, 20)]: 200_000 } },
    };
    const poco = (await login('LBAPOCO', usuarios, { store: memoryStore() })).body.profile;
    assert.equal(poco.tier.id, 'bronce');
    assert.deepEqual(poco.deposit, { ok: false, amount: 60, min: 100 });
    const japones = poco.benefits.find((b) => b.id === 'indicador');
    assert.equal(japones.unlocked, false);
    assert.equal(japones.needsDeposit, true);
    assert.equal(japones.url, undefined);
    assert.deepEqual(poco.tasks.map((t) => [t.id, t.done]), [['deposito', false], ['operar', true], ['bronce', true], ['plata', false]]);
    assert.equal(poco.tasks[0].current, 60);
    resetState();
    const justo = (await login('LBAJUSTO', usuarios, { store: memoryStore() })).body.profile;
    assert.equal(justo.deposit.ok, true);
    assert.equal(justo.benefits.find((b) => b.id === 'indicador').unlocked, true);
    assert.equal(justo.tasks[0].done, true);
  });

  it('cuenta como depositado si el total depositado llega a 100, y lo recuerda', async () => {
    const usuarios = { LBAOLDDEP: { since: day(2026, 9, 1), deposit: false, totalDeposit: 419 } };
    const store = memoryStore();
    const calls = [];
    const { body } = await login('LBAOLDDEP', usuarios, { store, calls });
    assert.equal(body.profile.deposited, true);
    assert.ok(calls.some((c) => c.path.endsWith('/money/net/deposit/total')));
    resetState();
    calls.length = 0;
    await login('LBAOLDDEP', usuarios, { store, calls });
    assert.ok(!calls.some((c) => c.path.endsWith('/money/net/deposit/total'))); // ya guardado
  });

  it('el depósito vale por cualquier señal de LBANK, no solo por el campo deposit', async () => {
    const recent = [{ assetCode: 'USDT', assetNum: '150', status: 'Completed' }];
    const cases = {
      LBAVOLUME: [{ since: OCT_1, deposit: false, futures: { [day(2026, 10, 5)]: 2_000 } }, false], // operar no basta
      LBASPOT: [{ since: OCT_1, deposit: false, spot: 120 }, true], // transferencia interna: solo saldo
      LBAFUTBAL: [{ since: OCT_1, deposit: false, futuresBalance: 150 }, true],
      LBASMALL: [{ since: OCT_1, deposit: false, futuresBalance: 80 }, false], // menos de 100
      LBADUST: [{ since: OCT_1, deposit: false, spot: 0.4 }, false], // polvo: no cuenta
      LBABTC: [{ since: OCT_1, deposit: false, recent: [{ ...recent[0], assetCode: 'BTC' }] }, false], // solo cuenta USDT
      LBAUSDC: [{ since: OCT_1, deposit: false, recent: [{ ...recent[0], assetCode: 'USDC' }] }, true], // USDC también cuenta
      LBARECENT: [{ since: OCT_1, deposit: false, recent }, true], // aún no está en el total
      LBAPENDING: [{ since: OCT_1, deposit: false, recent: [{ ...recent[0], status: 'Processing' }] }, false],
      LBAFAIL: [{ since: OCT_1, deposit: false, failMoney: true }, null], // sin dato: no se avisa
    };
    const usuarios = Object.fromEntries(Object.entries(cases).map(([uid, [u]]) => [uid, u]));
    for (const [uid, [, expected]] of Object.entries(cases)) {
      resetState();
      const { status, body } = await login(uid, usuarios, { store: memoryStore() });
      assert.equal(status, 200, uid);
      assert.equal(body.profile.deposited, expected === null ? true : expected, uid);
    }
  });

  it('si no llega a 100, no vuelve a preguntar a LBANK en 10 minutos (salvo depósito de hoy)', async () => {
    const usuarios = { LBANODEP: { since: OCT_1, deposit: false } };
    const store = memoryStore();
    const calls = [];
    await login('LBANODEP', usuarios, { store, calls });
    assert.equal(calls.filter((c) => c.path.includes('/money/')).length, 2);
    resetState();
    calls.length = 0;
    await login('LBANODEP', usuarios, { store, calls, now: NOW + 5 * 60_000 });
    assert.equal(calls.filter((c) => c.path.includes('/money/')).length, 0);
    // LBANK dice que hoy ha depositado: se vuelve a mirar ya.
    resetState();
    calls.length = 0;
    Object.assign(usuarios.LBANODEP, { deposit: true, totalDeposit: 150 });
    const { body } = await login('LBANODEP', usuarios, { store, calls, now: NOW + 6 * 60_000 });
    assert.equal(body.profile.deposited, true);
  });

  it('con el historial a medio cargar, no guarda el resultado 10 minutos', async () => {
    const usuarios = { LBALONG: { since: day(2025, 1, 10), futures: { [day(2026, 10, 2)]: 500 } } };
    const store = memoryStore();
    const calls = [];
    const first = await login('LBALONG', usuarios, { store, calls });
    assert.equal(first.body.profile.volume.complete, false);
    calls.length = 0;
    await login('LBALONG', usuarios, { store, calls, now: NOW + 20_000 });
    assert.equal(calls.length, 0); // aún en caché
    await login('LBALONG', usuarios, { store, calls, now: NOW + 40_000 });
    assert.ok(calls.length > 0); // a los 30 s se vuelve a pedir y sigue cargando
  });

  it('solo cuenta futuros; LBANK_TRADE_TYPES puede sumar otros tipos', async () => {
    assert.equal((await login('LBA000MIX', users)).body.profile.tier.id, 'bronce');
    resetState();
    const env = { ...ENV, LBANK_TRADE_TYPES: '1,2' };
    assert.equal((await login('LBA000MIX', users, { env })).body.profile.tier.id, 'plata'); // 1.030.000
  });

  it('con Blobs, la segunda entrada solo pide ayer y hoy', async () => {
    const store = memoryStore();
    const calls = [];
    await login('LBA000BRONZE', users, { store, calls });
    resetState();
    calls.length = 0;
    const { body } = await login('LBA000BRONZE', users, { store, calls, now: NOW + 3_600_000 });
    assert.equal(body.profile.volume.lifetime, 112_000);
    assert.equal(calls.length, 4); // registro, volumen, operaciones de hoy y comisión pagada
    assert.equal(Number(calls[1].params.startTime), dayStart(NOW) - DAY_MS);
  });

  it('rechaza cuentas que no son del equipo o no directas', async () => {
    assert.deepEqual((await login('LBA0OTHER', users)).body, { ok: false, code: 'not_registered' });
    assert.deepEqual((await login('LBA000SUB', users)).body, { ok: false, code: 'not_direct' });
    resetState(); // la respuesta anterior está en caché
    const env = { ...ENV, REQUIRE_DIRECT_INVITE: 'false' };
    assert.equal((await login('LBA000SUB', users, { env })).body.profile.tier.id, 'platino');
  });

  it('UID no válido', async () => {
    const { status, body } = await login('hola', users);
    assert.equal(status, 400);
    assert.equal(body.code, 'invalid_uid');
  });

  it('/api/me devuelve el panel con el token y ok:false sin él', async () => {
    const { body } = await login('LBA000BRONZE', users);
    const me = await handleApi(request('/api/me', { token: body.token }), ENV, { now: NOW + 60_000 });
    assert.equal(me.status, 200);
    const profile = (await me.json()).profile;
    assert.equal(profile.tier.id, 'bronce');
    assert.equal(profile.volume.month, 12_000);
    const anon = await handleApi(request('/api/me'), ENV, { now: NOW });
    assert.deepEqual(await anon.json(), { ok: false, code: 'no_session' });
  });

  it('/api/academia solo con sesión', async () => {
    const { body } = await login('LBA000BRONZE', users);
    const res = await handleApi(request('/api/academia', { token: body.token }), ENV, { now: NOW + 60_000 });
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.ok(Array.isArray(data.modulos));
    assert.equal(data.modulos[0].clases[0].titulo, 'Introducción a la Formación de XZ TRADERS');
    assert.equal(data.modulos[0].clases[0].youtube, 'htSv8wdtvSk');
    assert.deepEqual(data.modulos[0].clases.map((c) => c.youtube), ['htSv8wdtvSk', 'uF7UbG9czMQ', '8wwK9dOlQy8']);
    const anon = await handleApi(request('/api/academia'), ENV, { now: NOW });
    assert.deepEqual(await anon.json(), { ok: false, code: 'no_session' });
  });

  it('academia: solo clases con un ID de YouTube válido y sin módulos vacíos', () => {
    const list = academiaForMembers([
      { id: 'm1', titulo: 'Módulo 1', clases: [
        { id: 'a', titulo: 'Bien', youtube: 'dQw4w9WgXcQ', duracion: '10:00', privado: 'no se envía' },
        { id: 'b', titulo: 'Enlace entero', youtube: 'https://youtu.be/dQw4w9WgXcQ' },
        { id: 'c', titulo: 'Inyección', youtube: 'x" onload="y' },
      ] },
      { id: 'm2', titulo: 'Vacío', clases: [{ id: 'd', titulo: 'Sin vídeo', youtube: '' }] },
    ]);
    assert.deepEqual(list, [{ id: 'm1', titulo: 'Módulo 1', descripcion: '', clases: [{ id: 'a', titulo: 'Bien', descripcion: '', youtube: 'dQw4w9WgXcQ', duracion: '10:00' }] }]);
  });

  it('acceso con BingX sin sus claves: en espera (no llama a LBANK)', async () => {
    const calls = [];
    const res = await handleApi(request('/api/login', { method: 'POST', body: { uid: '123456789', exchange: 'bingx' } }), ENV, { fetchImpl: fakeLBank(users, calls), now: NOW });
    assert.deepEqual(await res.json(), { ok: false, code: 'bingx_pending' });
    assert.equal(calls.length, 0);
  });

  it('socio de BingX: todos los indicadores; el resto de ventajas, no', () => {
    const p = buildProfile({ uid: '123456789', stats: { exchange: 'bingx', lifetime: 3_000_000, month: 6_000_000, deposit: { ok: true, amount: 200 } } }, ENV);
    assert.equal(p.exchange, 'bingx');
    const open = p.benefits.filter((b) => b.unlocked).map((b) => b.id);
    assert.deepEqual(open, ['indicador', 'bollinger', 'fibonacci', 'oscilador', 'soportes-resistencias', 'volume-profile', 'mapa-liquidaciones', 'senales']);
    const vip = p.benefits.find((b) => b.id === 'grupo-vip');
    assert.equal(vip.unlocked, false);
    assert.equal(vip.lbankOnly, true);
    assert.equal(vip.url, undefined);
    assert.ok(!p.tasks.some((t) => t.id === 'premio-mes'));
    assert.equal(p.tasks[0].title, 'Deposita 100 USDT o USDC en BingX');
    const lbank = buildProfile({ uid: 'LBA1', stats: { lifetime: 3_000_000, deposit: { ok: true } } }, ENV);
    assert.equal(lbank.exchange, 'lbank');
  });

  it('CORS solo para la web de ALLOWED_ORIGINS', async () => {
    const origin = 'https://socios.xztraders.com';
    const preflight = await handleApi(request('/api/login', { method: 'OPTIONS', origin }), ENV);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
    assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/);
    const res = await handleApi(request('/api/login', { method: 'POST', body: { uid: 'LBA000BRONZE' }, origin }), ENV, {
      fetchImpl: fakeLBank(users),
      now: NOW,
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), origin);
    const other = await handleApi(request('/api/me', { origin: 'https://evil.example' }), ENV, { now: NOW });
    assert.equal(other.headers.get('Access-Control-Allow-Origin'), null);
  });

  it('la web xztraders.com está permitida aunque no esté en ALLOWED_ORIGINS', async () => {
    for (const origin of ['https://xztraders.com', 'https://www.xztraders.com']) {
      const res = await handleApi(request('/api/login', { method: 'OPTIONS', origin }), { ...ENV, ALLOWED_ORIGINS: '' });
      assert.equal(res.headers.get('Access-Control-Allow-Origin'), origin);
    }
  });

  it('rechaza POST desde otra web', async () => {
    const res = await handleApi(
      request('/api/login', { method: 'POST', body: { uid: 'LBA000BRONZE' }, origin: 'https://evil.example' }),
      ENV,
      { fetchImpl: fakeLBank(users), now: NOW }
    );
    assert.equal(res.status, 403);
  });

  it('métodos y rutas', async () => {
    assert.equal((await handleApi(request('/api/login'), ENV)).status, 405);
    assert.equal((await handleApi(request('/api/nada'), ENV)).status, 404);
  });

  it('sin secretos responde unavailable', async () => {
    const { status, body } = await login('LBA000BRONZE', users, { env: { ...ENV, SESSION_SECRET: 'corto' } });
    assert.equal(status, 503);
    assert.equal(body.code, 'unavailable');
  });

  it('error de LBANK → unavailable', async () => {
    const fetchImpl = async () => Response.json({ result: 'false', msg: 'bad sign', error_code: 10003 });
    const res = await handleApi(request('/api/login', { method: 'POST', body: { uid: 'LBA000BRONZE' } }), ENV, {
      fetchImpl,
      now: NOW,
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).code, 'unavailable');
  });

  it('caché por UID: la segunda entrada no llama a LBANK', async () => {
    const calls = [];
    await login('LBA000BRONZE', users, { calls, ip: '2.2.2.2' });
    await login('LBA000BRONZE', users, { calls, ip: '2.2.2.2' });
    assert.equal(calls.length, 5); // registro, volumen, hoy, comisión pagada y depósito, solo la primera vez
  });
});

describe('límites contra el abuso', () => {
  beforeEach(() => resetState());

  const users = {
    LBA000BRONZE: { since: day(2026, 9, 10), futures: { [day(2026, 9, 20)]: 100_000 } },
  };

  it('por IP: 10 intentos cada 10 minutos (también con UID no válido)', async () => {
    for (let i = 0; i < 10; i++) assert.notEqual((await login('ZZZ', users, { ip: '3.3.3.3' })).status, 429);
    const { status, body, res } = await login('LBA000BRONZE', users, { ip: '3.3.3.3' });
    assert.equal(status, 429);
    assert.equal(body.code, 'rate_limited');
    assert.equal(res.headers.get('Retry-After'), '600');
    assert.equal((await login('LBA000BRONZE', users, { ip: '4.4.4.4' })).status, 200); // otra IP sí
    assert.equal((await login('LBA000BRONZE', users, { ip: '3.3.3.3', now: NOW + 10 * 60_000 })).status, 200); // y pasado el rato
  });

  it('por red: 25 intentos cada 10 minutos aunque cambie la IP dentro del bloque', async () => {
    for (let i = 0; i < 25; i++) assert.notEqual((await login('ZZZ', users, { ip: `160.79.106.${i}` })).status, 429);
    assert.equal((await login('LBA000BRONZE', users, { ip: '160.79.106.200' })).status, 429);
    assert.equal((await login('LBA000BRONZE', users, { ip: '160.79.107.1' })).status, 200); // otro bloque, sí
    for (let i = 0; i < 25; i++) await login('ZZZ', users, { ip: `2001:db8:1:2::${(i + 1).toString(16)}` });
    assert.equal((await login('LBA000BRONZE', users, { ip: '2001:db8:1:2:ffff::9' })).status, 429);
  });

  it('bloques de red de IPv4 e IPv6', () => {
    assert.equal(networkOf('160.79.106.143'), '160.79.106.0/24');
    assert.equal(networkOf('::ffff:10.1.2.3'), '10.1.2.0/24');
    assert.equal(networkOf('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
    assert.equal(networkOf('2001:db8::1'), '2001:db8:0:0::/64');
  });

  it('por IP: como mucho 10 UID distintos al día que no son de socios', async () => {
    // Los UID de socios no gastan cupo.
    assert.equal((await login('LBA000BRONZE', users, { ip: '5.5.5.5', now: NOW - 20 * 60_000 })).status, 200);
    for (let i = 0; i < 10; i++) assert.equal((await login(`LBA00001${i}`, users, { ip: '5.5.5.5', now: NOW + i * 120_000 })).body.code, 'not_registered');
    const { status, body } = await login('LBA000006', users, { ip: '5.5.5.5', now: NOW + 30 * 60_000 });
    assert.equal(status, 429);
    assert.equal(body.code, 'too_many_uids');
    assert.equal((await login('LBA000011', users, { ip: '5.5.5.5', now: NOW + 30 * 60_000 })).body.code, 'not_registered'); // los ya probados, sí
  });

  it('por UID: 20 intentos por hora aunque vengan de IP distintas', async () => {
    for (let i = 0; i < 20; i++) assert.equal((await login('LBA000BRONZE', users, { ip: `6.6.6.${i}` })).status, 200);
    const { status, body } = await login('LBA000BRONZE', users, { ip: '6.6.7.1' });
    assert.equal(status, 429);
    assert.equal(body.code, 'rate_limited');
  });

  it('global: como mucho 10 comprobaciones en LBANK por minuto', async () => {
    for (let i = 0; i < 10; i++) await login(`LBA00010${i}`, users, { ip: `7.7.7.${i}` });
    const { status, body } = await login('LBA000200', users, { ip: '7.7.8.1' });
    assert.equal(status, 503);
    assert.equal(body.code, 'busy');
    assert.equal((await login('LBA000200', users, { ip: '7.7.8.1', now: NOW + 60_000 })).body.code, 'not_registered');
  });

  it('las actualizaciones en segundo plano dejan 4 comprobaciones por minuto para quien entra', async () => {
    const { body: first } = await login('LBA000BRONZE', users, { now: NOW - 11 * 60_000 }); // ya fuera de la caché de 10 min
    for (let i = 0; i < 6; i++) await login(`LBA00030${i}`, users, { ip: `7.7.9.${i}` });
    const refresh = await handleApi(request('/api/login', { method: 'POST', body: { uid: 'LBA000BRONZE' }, token: first.token }), ENV, { fetchImpl: fakeLBank(users), ip: '7.7.9.50', now: NOW });
    assert.equal((await refresh.json()).code, 'busy');
    const fresh = await login('LBA000999', users, { ip: '7.7.9.51' }); // quien entra sí llega a LBANK
    assert.equal(fresh.body.code, 'not_registered');
  });

  it('con Blobs, los límites valen en todas las instancias de la función', async () => {
    const data = new Map();
    const limitStore = { get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v) };
    for (let i = 0; i < 10; i++) await login('ZZZ', users, { ip: '8.8.8.8', limitStore });
    resetState(); // otra instancia: la memoria empieza vacía
    assert.equal((await login('LBA000BRONZE', users, { ip: '8.8.8.8', limitStore })).status, 429);
    assert.ok([...data.keys()].every((k) => !k.includes('8.8.8.8') && !k.includes('LBA000BRONZE')), 'IP y UID nunca en claro');
  });

  it('si Blobs falla, sigue limitando en memoria', async () => {
    const broken = { get: async () => { throw new Error('caído'); }, set: async () => { throw new Error('caído'); } };
    for (let i = 0; i < 10; i++) await login('ZZZ', users, { ip: '9.9.9.9', limitStore: broken });
    assert.equal((await login('LBA000BRONZE', users, { ip: '9.9.9.9', limitStore: broken })).status, 429);
  });
});

describe('errores y cabeceras', () => {
  beforeEach(() => resetState());

  it('un error inesperado no devuelve detalles', async () => {
    const store = { get: async () => { throw new TypeError('detalle interno secreto'); }, set: async () => {} };
    const { status, body } = await login('LBA000BRONZE', { LBA000BRONZE: { since: day(2026, 9, 10) } }, { store });
    assert.equal(status, 500);
    assert.deepEqual(body, { ok: false, code: 'unavailable' });
  });

  it('las respuestas llevan cabeceras de seguridad', async () => {
    const res = await handleApi(request('/api/me'), ENV, { now: NOW });
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
    assert.match(res.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  });

  it('un token de más de 4 KB no se procesa', () => {
    const withToken = (t) => new Request('https://x.test/api/me', { headers: { Authorization: `Bearer ${t}` } });
    assert.equal(readBearer(withToken('abc.def')), 'abc.def');
    assert.equal(readBearer(withToken('a'.repeat(5000))), null);
  });
});

describe('contraseña de socios (LOGIN_PASSWORD)', () => {
  beforeEach(() => resetState());
  const PASS_ENV = { ...ENV, LOGIN_PASSWORD: 'clave-socios' };
  const users = { LBA000BRONZE: { since: day(2026, 9, 10), futures: { [day(2026, 9, 20)]: 100_000 } } };
  const send = (body, token) =>
    handleApi(request('/api/login', { method: 'POST', body, token }), PASS_ENV, { fetchImpl: fakeLBank(users), ip: '7.7.7.7', now: NOW }).then(async (r) => ({ status: r.status, body: await r.json() }));

  it('sin la contraseña o con una mala no entra (ni pregunta a LBANK)', async () => {
    assert.equal((await send({ uid: 'LBA000BRONZE' })).body.code, 'bad_password');
    const bad = await send({ uid: 'LBA000BRONZE', password: 'otra' });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.code, 'bad_password');
  });

  it('con la contraseña entra (da igual los espacios de los lados)', async () => {
    const { body } = await send({ uid: 'LBA000BRONZE', password: ' clave-socios ' });
    assert.equal(body.ok, true);
  });

  it('la actualización en segundo plano entra con la sesión del mismo UID, no con la de otro', async () => {
    const own = createSession({ uid: 'LBA000BRONZE', stats: {} }, ENV.SESSION_SECRET, NOW);
    assert.equal((await send({ uid: 'LBA000BRONZE' }, own)).body.ok, true);
    const other = createSession({ uid: 'LBA000OTHER', stats: {} }, ENV.SESSION_SECRET, NOW);
    assert.equal((await send({ uid: 'LBA000BRONZE' }, other)).body.code, 'bad_password');
  });
});

describe('cuenta de demostración (PACOMASTER)', () => {
  beforeEach(() => resetState());

  it('entra sin LBANK, con el nivel y el premio del mes más altos y sin enlaces privados', async () => {
    const calls = [];
    const { status, body } = await login('pacomaster', {}, { calls, env: { ...ENV, URL_GRUPO_PRIVADO: 'https://t.me/+secreto', URL_LINEA_DIRECTA: 'https://wa.me/34000' } });
    assert.equal(status, 200);
    assert.equal(calls.length, 0);
    const p = body.profile;
    assert.equal(p.uid, 'PACOMASTER');
    assert.equal(p.demo, true);
    assert.equal(p.tier.id, 'leyenda');
    assert.ok(p.benefits.every((b) => b.unlocked && b.url === null));
    assert.ok(!JSON.stringify(body).includes('secreto') && !JSON.stringify(body).includes('wa.me'));
    // /api/me con su sesión: igual, sin enlaces.
    const me = await handleApi(request('/api/me', { token: body.token }), ENV, { now: NOW });
    const mp = (await me.json()).profile;
    assert.equal(mp.demo, true);
    assert.ok(mp.benefits.every((b) => b.url === null));
  });
});

describe('navegación instantánea (precarga de las secciones)', () => {
  it('la huella de PRERENDER_RULES está en la CSP de todas las páginas de socio', async () => {
    const { createHash } = await import('node:crypto');
    const { readdirSync, existsSync } = await import('node:fs');
    const js = readFileSync(new URL('../assets/js/main.js', import.meta.url), 'utf8');
    const rules = js.match(/const PRERENDER_RULES = '([^']+)';/)[1];
    JSON.parse(rules); // JSON válido
    const hash = `'sha256-${createHash('sha256').update(rules).digest('base64')}'`;
    const dir = new URL('../socios/', import.meta.url);
    const pages = ['index.html', ...readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `${d.name}/index.html`)];
    for (const page of pages) {
      const file = new URL(page, dir);
      if (!existsSync(file)) continue;
      const html = readFileSync(file, 'utf8');
      if (!html.includes("script-src 'self'")) continue; // páginas que solo redirigen
      assert.ok(html.includes(hash), `falta la huella en socios/${page}`);
    }
  });
});
