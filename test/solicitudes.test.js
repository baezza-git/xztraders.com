import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { DAY_MS, dayStart } from '../src/history.js';
import { memoryAccounts } from '../src/cuentas.js';
import { CB_TRADE_LINK, cashbackApprovedEmail, cashbackFrom, cashbackSnapshot, cashbackSummary, cashbackWorkbook } from '../src/solicitudes.js';
import { clearLogs, pendingLogs } from '../src/log.js';
import { buildXlsx, crc32 } from '../src/xlsx.js';

// Solicitudes de cashback (src/solicitudes.js): el socio lo pide y el dueño lo aprueba.
const ENV = {
  LBANK_API_KEY: 'test-api-key',
  LBANK_API_SECRET: 'test-secret',
  SESSION_SECRET: 'x'.repeat(40),
  ALLOWED_ORIGINS: 'https://xztraders.com',
  SUPABASE_URL: 'https://demo.supabase.co',
  SUPABASE_SERVICE_KEY: 'service',
  RESEND_API_KEY: 're_test',
};
const NOW = Date.UTC(2026, 11, 24, 10); // 24 dic, 11:00 en España
const ADMIN_TOKEN = createSession({ adm: 1, acc: 'acc-1' }, `${ENV.SESSION_SECRET}:admin`, NOW, 24 * 365);
const H8 = 8 * 3_600_000;
const day = (y, m, d) => Date.UTC(y, m - 1, d) - H8;
const USERS = {
  LBA000SOCIO: { since: day(2026, 11, 1), futures: { [day(2026, 12, 20)]: 50_000 } },
  LBA000NUEVO: { since: day(2026, 11, 1), futures: {}, deposit: false },
};

function fakeLBank(users) {
  return async (url) => {
    const u = new URL(url);
    const params = Object.fromEntries(u.searchParams);
    const user = users[params.openId || params.numOpenId];
    let data = [];
    if (u.pathname.endsWith('/invite/user/info')) {
      data = user ? { openId: params.openId, inviteResult: true, directInvitation: true, createTime: user.since, deposit: user.deposit ?? true, currencyTotalFeeAmt: '0', contractTotalFeeAmt: '0' } : { inviteResult: false };
    } else if (u.pathname.endsWith('/money/net/deposit/total')) {
      const total = user?.deposit === false ? 0 : 500;
      data = { totalDeposit: String(total), totalWithdraw: '0', netDeposit: String(total) };
    } else if (u.pathname.endsWith('/trade/user')) {
      const series = (params.tradeType === '1' ? user?.futures : null) || {};
      for (let d = dayStart(Number(params.startTime)); d <= Number(params.endTime); d += DAY_MS) data.push({ statsDate: d, tradeAmt: String(series[d] ?? 0), feeAmt: '0' });
    } else if (u.pathname.endsWith('/future/tradeTotalNew')) {
      data = { turnover: '0', fee: '0', payFee: '0' };
    }
    return Response.json({ result: 'true', error_code: 0, data, ts: 1 });
  };
}

let accounts;
let now;
// Correos que manda el servidor (sent) y cómo responde el «Resend» de prueba.
let sent;
let mailFails;
const api = (path, { method = 'GET', body, token, adminKey } = {}) =>
  handleApi(
    new Request(`https://xztraders-socios.netlify.app${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: 'https://xztraders.com', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(adminKey ? { Authorization: `Bearer ${adminKey}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    ENV,
    {
      fetchImpl: fakeLBank(USERS),
      now,
      accounts,
      mailer: async (m) => {
        if (mailFails && /Cashback aprobado/.test(m.subject)) throw new Error('Resend: HTTP 500');
        sent.push(m);
      },
    }
  ).then(async (r) => ({ status: r.status, ...(await r.json()) }));

// Cuenta confirmada y sesión abierta con email y contraseña.
async function member(uid, email, extra = {}) {
  await api('/api/registro', { method: 'POST', body: { email, password: 'clave-segura', uid } });
  const row = [...accounts.rows.values()].find((r) => r.email === email);
  await accounts.update(row.id, { verified: true, ...extra });
  const r = await api('/api/login', { method: 'POST', body: { email, password: 'clave-segura' } });
  return { id: row.id, token: r.token };
}

beforeEach(() => {
  resetState();
  accounts = memoryAccounts();
  now = NOW;
  sent = [];
  mailFails = false;
  clearLogs();
});

describe('solicitudes de cashback', () => {
  it('solicitar → pendiente, con su depósito y volumen guardados', async () => {
    const { id, token } = await member('LBA000SOCIO', 'socio@ejemplo.com');
    assert.deepEqual((await api('/api/cashback', { token })).cashback, { estado: null, solicitado: null, revisado: null, desde: null });
    const r = await api('/api/cashback', { method: 'POST', token });
    assert.equal(r.ok, true);
    assert.equal(r.cashback.estado, 'pendiente');
    assert.equal(r.cashback.solicitado, NOW);
    const row = accounts.rows.get(id);
    assert.equal(row.cb_estado, 'pendiente');
    assert.equal(row.cb_datos.deposito, true);
    assert.equal(row.cb_datos.depositoUsdt, 500);
    assert.equal(row.cb_datos.volTotal, 50_000);
    // Pedirlo otra vez no cambia la fecha.
    now += 60_000;
    assert.equal((await api('/api/cashback', { method: 'POST', token })).cashback.solicitado, NOW);
    // Sin sesión, nada.
    assert.equal((await api('/api/cashback', { method: 'POST' })).status, 401);
  });

  it('el dueño aprueba con la clave: cuenta desde el día de LBANK siguiente', async () => {
    const { id, token } = await member('LBA000SOCIO', 'socio@ejemplo.com');
    await api('/api/cashback', { method: 'POST', token });
    assert.equal((await api('/api/admin/cashback', { adminKey: 'mala-clave-larga' })).status, 401);
    const list = await api('/api/admin/cashback', { adminKey: ADMIN_TOKEN });
    assert.equal(list.solicitudes.length, 1);
    assert.equal(list.solicitudes[0].email, 'socio@ejemplo.com');
    assert.equal(list.solicitudes[0].uid, 'LBA000SOCIO');
    assert.equal(list.solicitudes[0].datos.volTotal, 50_000);
    assert.ok(!JSON.stringify(list).includes('pass_hash'));

    now = NOW + 3_600_000;
    const ok = await api('/api/admin/cashback', { method: 'POST', adminKey: ADMIN_TOKEN, body: { id, estado: 'aprobado' } });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.equal(ok.solicitud.estado, 'aprobado');
    // 24 dic 11:00 en España = día de LBANK del 24 (empezó el 23 a las 17:00): cuenta desde el 25.
    assert.equal(ok.solicitud.desde, day(2026, 12, 25));
    assert.equal(cashbackFrom(now), day(2026, 12, 25));
    // Aprobar otra vez no mueve el inicio.
    now += 3 * 3_600_000; // (la sesión dura unas horas)
    assert.equal((await api('/api/admin/cashback', { method: 'POST', adminKey: ADMIN_TOKEN, body: { id, estado: 'aprobado' } })).solicitud.desde, day(2026, 12, 25));
    // El socio lo ve.
    assert.equal((await api('/api/cashback', { token })).cashback.estado, 'aprobado');
    // Estados raros, no.
    assert.equal((await api('/api/admin/cashback', { method: 'POST', adminKey: ADMIN_TOKEN, body: { id, estado: 'pagado' } })).status, 400);
  });

  it('rechazado: puede volver a pedirlo y vuelve a pendiente', async () => {
    const { id, token } = await member('LBA000SOCIO', 'socio@ejemplo.com');
    await api('/api/cashback', { method: 'POST', token });
    await api('/api/admin/cashback', { method: 'POST', adminKey: ADMIN_TOKEN, body: { id, estado: 'rechazado' } });
    assert.equal((await api('/api/cashback', { token })).cashback.estado, 'rechazado');
    now += 3_600_000;
    const again = await api('/api/cashback', { method: 'POST', token });
    assert.equal(again.cashback.estado, 'pendiente');
    assert.equal(again.cashback.solicitado, now);
  });

  it('master: se ve como aprobado sin guardar nada; demo: no puede pedirlo', async () => {
    const { id, token } = await member('LBA000NADIE', 'yo@ejemplo.com', { master: true });
    assert.equal((await api('/api/cashback', { token })).cashback.estado, 'aprobado');
    assert.equal(accounts.rows.get(id).cb_estado, undefined);
    const demo = await api('/api/login', { method: 'POST', body: { uid: 'DEMO' } });
    if (demo.token) assert.equal((await api('/api/cashback', { method: 'POST', token: demo.token })).code, 'demo');
  });

  it('Excel: dos hojas (pendientes y todas) con UID, depósito y volumen', () => {
    const snap = cashbackSnapshot({ deposited: true, deposit: { ok: true, amount: 250.5 }, week: 1000, month: 12_000.456, previousMonth: 3000, lifetime: 90_000, lastTrade: day(2026, 12, 22), since: day(2026, 11, 1) }, NOW);
    assert.equal(snap.volMes, 12_000.46);
    const list = [
      { id: 'a', email: 'ana@x.com', exchange: 'lbank', uid: 'LBA1', cb_estado: 'pendiente', cb_solicitado_at: '2026-12-23T10:00:00Z', cb_datos: snap },
      { id: 'b', email: 'bea@x.com', exchange: 'lbank', uid: 'LBA2', cb_estado: 'aprobado', cb_solicitado_at: '2026-12-22T10:00:00Z', cb_revisado_at: '2026-12-22T12:00:00Z', cb_desde: new Date(day(2026, 12, 23)).toISOString(), cb_datos: snap },
      { id: 'm', email: 'yo@x.com', exchange: 'lbank', uid: 'LBA3', master: true, cb_estado: 'pendiente', cb_solicitado_at: '2026-12-22T10:00:00Z' },
    ];
    assert.deepEqual(cashbackSummary(list), { total: 2, pendientes: 1, aprobados: 1, rechazados: 0 });
    const files = unzip(cashbackWorkbook(list));
    assert.ok(files['xl/workbook.xml'].includes('name="Pendientes"'));
    const pend = files['xl/worksheets/sheet1.xml'];
    const all = files['xl/worksheets/sheet2.xml'];
    assert.ok(pend.includes('ana@x.com') && !pend.includes('bea@x.com'));
    assert.ok(all.includes('ana@x.com') && all.includes('bea@x.com'));
    assert.ok(!all.includes('yo@x.com')); // la master no sale
    assert.ok(all.includes('LBA1') && all.includes('<v>250.5</v>') && all.includes('<v>12000.46</v>'));
    assert.ok(all.includes('Aprobado') && all.includes('23/12/2026'));
  });

  it('xlsx: ZIP válido (CRC correcto) y texto escapado', () => {
    assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
    const files = unzip(buildXlsx([{ name: 'A/B', head: ['x'], rows: [['<b>&"=SUMA(1)']] }]));
    assert.ok(files['xl/workbook.xml'].includes('name="A B"'));
    assert.ok(files['xl/worksheets/sheet1.xml'].includes('&lt;b&gt;&amp;&quot;=SUMA(1)'));
    assert.ok(files['xl/worksheets/sheet1.xml'].includes('t="inlineStr"')); // texto, nunca fórmula
  });
});

// Lee el ZIP (cabeceras locales) y comprueba el CRC de cada archivo.
function unzip(buf) {
  const out = {};
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const crc = buf.readUInt32LE(p + 14);
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extra = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString();
    const data = inflateRawSync(buf.subarray(p + 30 + nameLen + extra, p + 30 + nameLen + extra + size));
    assert.equal(crc32(data), crc, name);
    out[name] = data.toString();
    p += 30 + nameLen + extra + size;
  }
  return out;
}

describe('administración: entrar con email y contraseña', () => {
  beforeEach(() => resetState());
  it('solo la cuenta master verificada; lo demás, bad_credentials y cuenta para el bloqueo', async () => {
    const { hashPassword } = await import('../src/cuentas.js');
    const accs = memoryAccounts();
    const pass_hash = await hashPassword('clave-del-dueno-1');
    const owner = await accs.insert({ email: 'dueno@example.com', pass_hash, exchange: 'lbank', uid: 'LBA000DUENO' });
    await accs.update(owner.id, { verified: true, master: true });
    const socio = await accs.insert({ email: 'socio@example.com', pass_hash, exchange: 'lbank', uid: 'LBA000SOCIO' });
    await accs.update(socio.id, { verified: true });
    const store = new Map();
    const limitStore = { get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v) };
    const login = (body, ip = '5.5.5.5') =>
      handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://xztraders.com' }, body: JSON.stringify(body) }), ENV, { now: NOW, accounts: accs, ip, limitStore }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
    const list = (token) => handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/cashback', { headers: { Origin: 'https://xztraders.com', Authorization: `Bearer ${token}` } }), ENV, { now: NOW, accounts: accs, ip: '5.5.5.5', limitStore }).then((r) => r.status);

    // Un socio normal con su contraseña buena no entra.
    assert.equal((await login({ email: 'socio@example.com', password: 'clave-del-dueno-1' })).code, 'bad_credentials');
    assert.equal((await login({ email: 'dueno@example.com', password: 'mala' })).code, 'bad_credentials');
    assert.equal((await login({ email: 'nadie@example.com', password: 'x' })).code, 'bad_credentials');
    const ok = await login({ email: ' Dueno@Example.com ', password: 'clave-del-dueno-1' });
    assert.equal(ok.status, 200);
    assert.equal(await list(ok.token), 200);
    // 5 fallos desde una IP: bloqueada, también con la contraseña buena.
    for (let i = 0; i < 5; i++) await login({ email: 'dueno@example.com', password: 'mala' }, '6.6.6.6');
    assert.equal((await login({ email: 'dueno@example.com', password: 'clave-del-dueno-1' }, '6.6.6.6')).status, 429);
  });
});

// Correo «Cashback aprobado» (lo pidió el dueño el 1-1-2027): al aprobar, el
// socio recibe un correo para empezar a operar más barato.
describe('correo «Cashback aprobado»', () => {
  const cbMails = () => sent.filter((m) => /Cashback aprobado/.test(m.subject));
  const review = (id, estado) => api('/api/admin/cashback', { method: 'POST', adminKey: ADMIN_TOKEN, body: { id, estado } });

  it('al aprobar, le llega al socio (a su email) y el panel lo sabe', async () => {
    const { id, token } = await member('LBA000SOCIO', 'socio@ejemplo.com');
    await api('/api/cashback', { method: 'POST', token });
    const ok = await review(id, 'aprobado');
    assert.equal(ok.correo, 'enviado');
    const mails = cbMails();
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, 'socio@ejemplo.com');
    assert.match(mails[0].subject, /^Cashback aprobado: es hora de operar más barato/);
    // Aprobado el 24 a las 11:00 de España: cuenta desde el 24 a las 17:00; el primer pago, el 26 a las 3:02.
    assert.match(mails[0].text, /Desde el 24 de diciembre a las 17:00 \(hora de España\)/);
    assert.match(mails[0].text, /El primero, el 26 de diciembre/);
    assert.match(mails[0].text, /a las 3:02 \(hora de España\)/);
    assert.ok(mails[0].html.includes(CB_TRADE_LINK), 'botón Operar en LBANK');
  });

  it('aprobar otra vez, rechazar o volver a pendiente: sin correo', async () => {
    const { id, token } = await member('LBA000SOCIO', 'socio@ejemplo.com');
    await api('/api/cashback', { method: 'POST', token });
    assert.equal((await review(id, 'rechazado')).correo, undefined);
    assert.equal((await review(id, 'pendiente')).correo, undefined);
    assert.equal(cbMails().length, 0);
    await review(id, 'aprobado');
    now += 60_000;
    const twice = await review(id, 'aprobado');
    assert.equal(twice.correo, undefined, 'ya estaba aprobado');
    assert.equal(cbMails().length, 1);
  });

  it('si el correo falla, la aprobación se queda hecha, se registra y el panel lo dice', async () => {
    const { id, token } = await member('LBA000SOCIO', 'socio@ejemplo.com');
    await api('/api/cashback', { method: 'POST', token });
    mailFails = true;
    const r = await review(id, 'aprobado');
    assert.deepEqual([r.status, r.ok, r.correo, r.solicitud.estado], [200, true, 'fallo', 'aprobado']);
    assert.equal(accounts.rows.get(id).cb_estado, 'aprobado');
    const ev = pendingLogs().find((l) => l.evento === 'email_cashback_aprobado_fallo');
    assert.ok(ev, 'queda en el registro');
    assert.equal(ev.nivel, 'aviso');
    assert.ok(!JSON.stringify(pendingLogs()).includes('socio@ejemplo.com'), 'sin el email del socio en el registro');
  });

  it('una cuenta sin email: se aprueba igual y no se intenta mandar', async () => {
    const { id, token } = await member('LBA000SOCIO', 'socio@ejemplo.com');
    await api('/api/cashback', { method: 'POST', token });
    await accounts.update(id, { email: null });
    const r = await review(id, 'aprobado');
    assert.deepEqual([r.ok, r.correo], [true, 'sin_email']);
    assert.equal(cbMails().length, 0);
  });
});

describe('el texto del correo «Cashback aprobado»', () => {
  const ENV2 = { SITE_URL: 'https://xztraders.com' };
  const winter = cashbackApprovedEmail(ENV2, { desde: cashbackFrom(Date.UTC(2027, 0, 1, 12)) });

  it('10 % de la comisión (nunca del volumen), el riesgo y las frases que pide el dueño', () => {
    for (const t of [winter.text, winter.html]) {
      assert.match(t, /10 % de la comisión/);
      assert.doesNotMatch(t, /del volumen/i);
      assert.match(t, /No es un pago/);
      assert.match(t, /recomendación de inversión/);
      assert.match(t, /puedes perder dinero/);
      assert.doesNotMatch(t, /torneo|racha|premio|miedo y codicia|win rate|garantiz|seguro que ganas|copy ?trading|recomendado|BingX/i);
    }
  });

  it('marketing para operar: más barato, el ejemplo con «≈» y a la baja, y el botón a los futuros', () => {
    assert.match(winter.text, /operar más barato/);
    assert.match(winter.text, /cuanto más operes, más recuperas/i);
    assert.match(winter.text, /≈ 1,20 USDT de comisión y recuperas ≈ 0,12 USDT/);
    assert.match(winter.text, /≈ 1,20 USDT al día, ≈ 36 USDT al mes/);
    // 100 × 10 × 2 × 0,06 % × 10 % = 0,12 por operación; × 10 al día; × 30 al mes.
    assert.equal(Math.round(100 * 10 * 2 * 0.0006 * 0.1 * 10 * 30 * 100) / 100, 36);
    assert.match(winter.text, /Operar en LBANK: https:\/\/www\.lbank\.com\/futures\/btcusdt/);
    assert.match(winter.text, /https:\/\/xztraders\.com\/socios\/cashback\//);
    assert.match(winter.text, /Ranking semanal/);
    // Sin «lo que operaste antes no cuenta» (lo quitó el dueño el 1-1-2027).
    assert.doesNotMatch(winter.text, /operaste antes|no cuenta/);
  });

  it('las horas en España: invierno 17:00 y pago a las 3:02; verano 18:00 y pago a las 4:02', () => {
    assert.match(winter.text, /Desde el 1 de enero a las 17:00/);
    assert.match(winter.text, /a las 3:02 \(hora de España\)\. El primero, el 3 de enero/);
    const summer = cashbackApprovedEmail(ENV2, { desde: cashbackFrom(Date.UTC(2027, 6, 10, 9)) });
    assert.match(summer.text, /Desde el 10 de julio a las 18:00/);
    assert.match(summer.text, /a las 4:02 \(hora de España\)\. El primero, el 12 de julio/);
  });

  it('el HTML no deja pasar nada raro y lleva la web de SITE_URL', () => {
    const other = cashbackApprovedEmail({ SITE_URL: 'https://prueba.example.com/' }, { desde: cashbackFrom(NOW) });
    assert.ok(other.html.includes('https://prueba.example.com/socios/cashback/'));
    assert.ok(!other.html.includes('<script'));
    assert.ok(other.html.includes('el 10 % de la comisión de tus futuros en LBANK, cada día.'.replace(/^e/, 'E')));
  });
});

