import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { DAY_MS, dayStart } from '../src/history.js';
import { createSession } from '../src/session.js';
import { checkPassword, hashPassword, memoryAccounts, normalizeEmail, passwordProblem, tokenHash } from '../src/cuentas.js';

// Registro con email verificado (src/cuentas.js): Supabase y Resend, en memoria.
const ENV = {
  LBANK_API_KEY: 'test-api-key',
  LBANK_API_SECRET: 'test-secret',
  SESSION_SECRET: 'x'.repeat(40),
  ALLOWED_ORIGINS: 'https://xztraders.com',
  SUPABASE_URL: 'https://demo.supabase.co',
  SUPABASE_SERVICE_KEY: 'service',
  RESEND_API_KEY: 're_test',
};
const NOW = Date.UTC(2026, 11, 23, 12);
const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8;
const USERS = {
  LBA000SOCIO: { since: day(2026, 11, 1), futures: { [day(2026, 12, 20)]: 50_000 } },
  LBA000OTRO: { since: day(2026, 11, 1), futures: {} },
};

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


let accounts;
let mails;
let calls;
let now;
const mailer = async (m) => mails.push(m);
const call = (path, body, { token, ip = '3.3.3.3', env = ENV } = {}) =>
  handleApi(
    new Request(`https://xztraders-socios.netlify.app${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }),
    env,
    { fetchImpl: fakeLBank(USERS, calls), ip, now, accounts, mailer }
  ).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tokenFrom = (mail, kind) => mail.text.match(new RegExp(`#${kind}=([A-Za-z0-9_-]{43})`))[1];
const register = (extra = {}) => call('/api/registro', { email: 'Socio@Ejemplo.com ', password: 'clave-segura', uid: 'LBA000SOCIO', ...extra });

beforeEach(() => {
  resetState();
  accounts = memoryAccounts();
  mails = [];
  calls = [];
  now = NOW;
});

describe('cuentas: piezas', () => {
  it('email y contraseña', async () => {
    assert.equal(normalizeEmail(' Ana@Mail.COM '), 'ana@mail.com');
    assert.equal(normalizeEmail('no-es-email'), null);
    assert.equal(normalizeEmail('a@b'), null);
    assert.equal(passwordProblem('corta'), 'password_short');
    assert.equal(passwordProblem('x'.repeat(129)), 'password_long');
    assert.equal(passwordProblem('buena-clave'), null);
    const h = await hashPassword('buena-clave');
    assert.match(h, /^scrypt\$/);
    assert.equal(await checkPassword('buena-clave', h), true);
    assert.equal(await checkPassword('otra-clave', h), false);
    assert.notEqual(await hashPassword('buena-clave'), h); // sal distinta
  });
});

describe('/api/registro y /api/verificar', () => {
  it('registra, manda el email y, al confirmar, abre la sesión con la cuenta', async () => {
    const r = await register();
    assert.deepEqual(r, { status: 200, ok: true, sent: true });
    const [row] = [...accounts.rows.values()];
    assert.equal(row.email, 'socio@ejemplo.com');
    assert.equal(row.verified, false);
    assert.equal(row.uid, 'LBA000SOCIO');
    assert.ok(!JSON.stringify(row).includes('clave-segura'));
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, 'socio@ejemplo.com');
    const token = tokenFrom(mails[0], 'verificar');
    assert.equal(row.verify_hash, tokenHash(token)); // en la base de datos, solo el hash
    assert.ok(mails[0].html.includes(`https://xztraders.com/acceso/#verificar=${token}`));

    // Sin confirmar no entra.
    assert.equal((await call('/api/login', { email: 'socio@ejemplo.com', password: 'clave-segura' })).code, 'not_verified');
    const v = await call('/api/verificar', { token });
    assert.equal(v.ok, true);
    assert.equal(v.profile.uid, 'LBA000SOCIO');
    // El token vale una vez.
    assert.equal((await call('/api/verificar', { token })).code, 'token_invalid');
    // Con la sesión de la cuenta, /api/me responde.
    const me = await handleApi(new Request('https://xztraders-socios.netlify.app/api/me', { headers: { Authorization: `Bearer ${v.token}` } }), ENV, { now });
    assert.equal((await me.json()).ok, true);
  });

  it('cuenta master: todo desbloqueado, sin enlaces y sin preguntar al exchange', async () => {
    await register({ uid: 'LBA000NADIE' });
    const [row] = [...accounts.rows.values()];
    await accounts.update(row.id, { master: true });
    const before = calls.length;
    const opened = await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
    assert.equal(calls.length, before);
    assert.equal(opened.profile.master, true);
    assert.equal(opened.profile.pending, undefined);
    assert.ok(opened.profile.benefits.length > 0);
    assert.ok(opened.profile.benefits.every((b) => b.unlocked && b.url === null && b.hidden));
    assert.deepEqual(opened.profile.tasks, []);
    assert.equal(opened.profile.volume.lifetime, 0); // sin cifras inventadas
    // La actualización del panel sigue siendo master.
    const refresh = await call('/api/login', { uid: 'LBA000NADIE' }, { token: opened.token });
    assert.equal(refresh.profile.master, true);
    assert.equal(calls.length, before);
    // Y abre lo que pide el depósito.
    const sc = await handleApi(new Request('https://xztraders-socios.netlify.app/api/mercado/scalping?moneda=BTC&tf=1', { headers: { Authorization: `Bearer ${refresh.token}` } }), ENV, { now, fetchImpl: async () => Response.json([]) });
    assert.notEqual((await sc.json()).code, 'no_deposit');
    // Una cuenta normal no puede hacerse master con el UID.
    const plain = await call('/api/login', { uid: 'LBA000NADIE' });
    assert.notEqual(plain.profile?.master, true);
  });

  it('una cuenta pendiente puede corregir su UID: se comprueba en el exchange al momento', async () => {
    await register({ uid: 'LBA000NADIE' });
    const opened = await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
    assert.equal(opened.profile.pending, 'not_registered');
    // Sin sesión, no.
    assert.equal((await call('/api/cambiar-uid', { uid: 'LBA000SOCIO' })).code, 'no_session');
    assert.equal((await call('/api/cambiar-uid', { uid: '??' }, { token: opened.token })).code, 'invalid_uid');
    // Otro UID que tampoco es socio: sigue pendiente, con el UID nuevo guardado.
    const wrong = await call('/api/cambiar-uid', { uid: 'LBA000OTRAVEZ' }, { token: opened.token });
    assert.equal(wrong.ok, true);
    assert.equal(wrong.profile.uid, 'LBA000OTRAVEZ');
    assert.equal(wrong.profile.pending, 'not_registered');
    // El bueno: ya es socio y el panel se desbloquea.
    const fixed = await call('/api/cambiar-uid', { uid: 'LBA000SOCIO' }, { token: wrong.token });
    assert.equal(fixed.ok, true);
    assert.equal(fixed.profile.uid, 'LBA000SOCIO');
    assert.equal(fixed.profile.pending, undefined);
    assert.equal([...accounts.rows.values()][0].uid, 'LBA000SOCIO');
    // Ya socio: no puede cambiarlo (vería los datos de otro).
    assert.equal((await call('/api/cambiar-uid', { uid: 'LBA000OTRO' }, { token: fixed.token })).code, 'uid_locked');
    // Y entra con el UID nuevo.
    const again = await call('/api/login', { email: 'socio@ejemplo.com', password: 'clave-segura' });
    assert.equal(again.profile.uid, 'LBA000SOCIO');
  });

  it('no deja poner el UID de otra cuenta ya confirmada', async () => {
    await register();
    await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
    await register({ email: 'otra@ejemplo.com', uid: 'LBA000NADIE' });
    const opened = await call('/api/verificar', { token: tokenFrom(mails[1], 'verificar') });
    assert.equal((await call('/api/cambiar-uid', { uid: 'LBA000SOCIO' }, { token: opened.token })).code, 'uid_taken');
  });

  it('pide un UID con formato válido, un email válido y una contraseña larga', async () => {
    assert.equal((await register({ email: 'mal' })).code, 'email_invalid');
    assert.equal((await register({ password: '123' })).code, 'password_short');
    assert.equal((await register({ uid: '??' })).code, 'invalid_uid');
    assert.equal(accounts.rows.size, 0);
    assert.equal(mails.length, 0);
  });

  it('el UID no se comprueba al registrarse: entra al panel pendiente y se verifica dentro', async () => {
    const before = calls.length;
    assert.equal((await register({ uid: 'LBA000NADIE' })).ok, true);
    assert.equal(calls.length, before); // sin preguntar a LBANK
    const opened = await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
    assert.equal(opened.ok, true);
    assert.equal(opened.profile.pending, 'not_registered');
    assert.equal(opened.profile.tasks[0].id, 'registro');
    assert.equal(opened.profile.deposit.ok, false);
    assert.ok(opened.profile.benefits.every((b) => !b.unlocked));
    // Con todo bloqueado: los indicadores, no.
    const sc = await handleApi(new Request('https://xztraders-socios.netlify.app/api/mercado/scalping?moneda=BTC&tf=1', { headers: { Authorization: `Bearer ${opened.token}` } }), ENV, { now, fetchImpl: fakeLBank(USERS) });
    assert.equal((await sc.json()).code, 'no_deposit');
    // Entra también con email y contraseña, y la actualización del panel sigue abierta.
    const again = await call('/api/login', { email: 'socio@ejemplo.com', password: 'clave-segura' });
    assert.equal(again.profile.pending, 'not_registered');
    now += 60_000;
    const refresh = await call('/api/login', { uid: 'LBA000NADIE' }, { token: again.token });
    assert.equal(refresh.ok, true);
    assert.equal(refresh.profile.pending, 'not_registered');
    // Cuando ya sale como socio, el panel se desbloquea solo.
    USERS.LBA000NADIE = USERS.LBA000SOCIO;
    try {
      now += 60_000;
      const member = await call('/api/login', { uid: 'LBA000NADIE' }, { token: refresh.token });
      assert.equal(member.ok, true);
      assert.equal(member.profile.pending, undefined);
    } finally {
      delete USERS.LBA000NADIE;
    }
  });

  it('un email y un UID, una sola cuenta', async () => {
    await register();
    await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
    assert.equal((await register({ uid: 'LBA000OTRO' })).code, 'email_taken');
    assert.equal((await register({ email: 'otro@ejemplo.com' })).code, 'uid_taken');
  });

  it('el enlace caduca a las 48 horas y se puede pedir otro (como mucho uno por minuto)', async () => {
    await register();
    const first = tokenFrom(mails[0], 'verificar');
    now += 49 * 3_600_000;
    assert.equal((await call('/api/verificar', { token: first })).code, 'token_invalid');
    assert.deepEqual(await call('/api/reenviar', { email: 'socio@ejemplo.com' }), { status: 200, ok: true, sent: true });
    assert.equal(mails.length, 2);
    await call('/api/reenviar', { email: 'socio@ejemplo.com' });
    assert.equal(mails.length, 2); // otra vez en el mismo minuto: no
    // Para un email que no existe responde igual, sin mandar nada.
    assert.deepEqual(await call('/api/reenviar', { email: 'nadie@ejemplo.com' }), { status: 200, ok: true, sent: true });
    assert.equal(mails.length, 2);
    assert.equal((await call('/api/verificar', { token: tokenFrom(mails[1], 'verificar') })).ok, true);
  });
});

describe('/api/login con email', () => {
  const ready = async () => {
    await register();
    await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
  };

  it('entra con email y contraseña; con otra contraseña, no', async () => {
    await ready();
    const ok = await call('/api/login', { email: 'SOCIO@ejemplo.com', password: 'clave-segura' });
    assert.equal(ok.ok, true);
    assert.equal(ok.profile.uid, 'LBA000SOCIO');
    assert.equal((await call('/api/login', { email: 'socio@ejemplo.com', password: 'otra-clave' })).code, 'bad_credentials');
    assert.equal((await call('/api/login', { email: 'nadie@ejemplo.com', password: 'clave-segura' })).code, 'bad_credentials');
  });

  it('con el registro activo, solo con el UID ya no se entra; la actualización del panel abierto, sí', async () => {
    await ready();
    assert.equal((await call('/api/login', { uid: 'LBA000SOCIO' })).code, 'registro_requerido');
    const { token } = await call('/api/login', { email: 'socio@ejemplo.com', password: 'clave-segura' });
    const refresh = await call('/api/login', { uid: 'LBA000SOCIO' }, { token });
    assert.equal(refresh.ok, true);
    // La sesión nueva sigue siendo de la cuenta.
    const me = await handleApi(new Request('https://xztraders-socios.netlify.app/api/me', { headers: { Authorization: `Bearer ${refresh.token}` } }), ENV, { now });
    assert.equal((await me.json()).ok, true);
  });

  it('las sesiones antiguas (solo UID) dejan de valer con el registro activo', async () => {
    const old = createSession({ uid: 'LBA000SOCIO', stats: {} }, ENV.SESSION_SECRET, NOW);
    const me = (env) => handleApi(new Request('https://xztraders-socios.netlify.app/api/me', { headers: { Authorization: `Bearer ${old}` } }), env, { now }).then((r) => r.json());
    assert.equal((await me(ENV)).code, 'no_session');
    const { SUPABASE_URL, ...withoutAccounts } = ENV;
    assert.equal((await me(withoutAccounts)).ok, true); // sin Supabase, todo como antes
  });

  it('sin Supabase ni Resend, el registro responde unavailable', async () => {
    const { RESEND_API_KEY, ...env } = ENV;
    assert.equal((await call('/api/registro', { email: 'a@b.com', password: 'clave-segura', uid: 'LBA000SOCIO' }, { env })).code, 'unavailable');
  });
});

describe('/api/olvido y /api/restablecer', () => {
  it('manda el enlace, cambia la contraseña y abre la sesión', async () => {
    await register();
    await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
    now += 2 * 60_000;
    assert.deepEqual(await call('/api/olvido', { email: 'socio@ejemplo.com' }), { status: 200, ok: true, sent: true });
    const token = tokenFrom(mails[1], 'restablecer');
    assert.equal((await call('/api/restablecer', { token, password: 'corta' })).code, 'password_short');
    const r = await call('/api/restablecer', { token, password: 'clave-nueva-1' });
    assert.equal(r.ok, true);
    assert.equal((await call('/api/restablecer', { token, password: 'clave-nueva-2' })).code, 'token_invalid');
    assert.equal((await call('/api/login', { email: 'socio@ejemplo.com', password: 'clave-segura' })).code, 'bad_credentials');
    assert.equal((await call('/api/login', { email: 'socio@ejemplo.com', password: 'clave-nueva-1' })).ok, true);
  });

  it('el enlace caduca en una hora; sin cuenta, no manda nada', async () => {
    await register();
    await call('/api/verificar', { token: tokenFrom(mails[0], 'verificar') });
    now += 2 * 60_000;
    await call('/api/olvido', { email: 'socio@ejemplo.com' });
    now += 61 * 60_000;
    assert.equal((await call('/api/restablecer', { token: tokenFrom(mails[1], 'restablecer'), password: 'clave-nueva-1' })).code, 'token_invalid');
    await call('/api/olvido', { email: 'nadie@ejemplo.com' });
    assert.equal(mails.length, 2);
  });
});

describe('Supabase y Resend (peticiones reales simuladas)', () => {
  it('habla con PostgREST con la clave de servicio y si Supabase falla responde unavailable', async () => {
    const seen = [];
    const fetchImpl = async (url, init = {}) => {
      if (String(url).includes('supabase.co')) {
        seen.push({ url: String(url), method: init.method || 'GET', key: init.headers?.apikey, auth: init.headers?.Authorization });
        throw new TypeError('fetch failed');
      }
      return fakeLBank(USERS)(url);
    };
    const res = await handleApi(
      new Request('https://xztraders-socios.netlify.app/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://xztraders.com' }, body: JSON.stringify({ email: 'a@ejemplo.com', password: 'clave-segura' }) }),
      ENV,
      { fetchImpl, now, ip: '4.4.4.4' }
    );
    assert.equal(res.status, 502);
    assert.equal((await res.json()).code, 'unavailable');
    assert.equal(seen[0].url, 'https://demo.supabase.co/rest/v1/socios?select=*&limit=1&email=eq.a%40ejemplo.com');
    assert.equal(seen[0].key, 'service');
    assert.equal(seen[0].auth, undefined); // las claves sb_secret_ no van como Bearer
  });
});

describe('límites de las cuentas', () => {
  it('desde la misma conexión se puede registrar, reenviar y entrar varias veces sin «demasiados intentos»', async () => {
    for (let i = 0; i < 4; i++) assert.equal((await register()).ok, true);
    for (let i = 0; i < 6; i++) assert.equal((await call('/api/login', { email: 'socio@ejemplo.com', password: 'mala-clave' })).code, 'bad_credentials');
    assert.equal((await call('/api/reenviar', { email: 'socio@ejemplo.com' })).ok, true);
    // Y el login con UID (demo) sigue teniendo su propio cupo.
    assert.equal((await call('/api/login', { uid: 'PACOMASTER' })).ok, true);
  });

  it('sigue frenando a quien prueba muchas contraseñas', async () => {
    let last;
    for (let i = 0; i < 31; i++) last = await call('/api/login', { email: `x${i}@ejemplo.com`, password: 'mala-clave' });
    assert.equal(last.code, 'rate_limited');
  });
});
