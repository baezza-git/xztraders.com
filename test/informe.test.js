import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { memoryAccounts } from '../src/cuentas.js';
import { madridDay, memoryStats, visitPath } from '../src/estadisticas.js';
import { buildReport, checkNewUids, reportDay, reportEmail, sendReport } from '../src/informe.js';
import { runMailJob } from '../src/correos.js';
import { handleApi } from '../src/handler.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 24, 7, 37); // 08:37 en Madrid
const AYER = Date.UTC(2026, 11, 23, 12);
const iso = (ms) => new Date(ms).toISOString();
const env = { SESSION_SECRET: 's'.repeat(40), SUPABASE_URL: 'x', SUPABASE_SERVICE_KEY: 'x', RESEND_API_KEY: 'x', REPORT_TO: 'dueño@example.com' };

describe('informe diario', () => {
  it('el día de Madrid de ayer, también en verano y a medianoche', () => {
    assert.equal(reportDay(NOW).day, '2026-12-23');
    assert.equal(reportDay(Date.UTC(2026, 6, 15, 7, 37)).day, '2026-07-14');
    assert.equal(madridDay(Date.UTC(2026, 11, 23, 23, 30)), '2026-12-24'); // 00:30 en Madrid
  });

  it('junta socios, fases, cambios, emails, visitas y alertas', () => {
    const accounts = [
      { id: '1', email: 'a@x.com', exchange: 'lbank', uid: 'LBA1', verified: true, created_at: iso(AYER), verified_at: iso(AYER), mail_stage: 'uid' },
      { id: '2', email: 'b@x.com', exchange: 'lbank', uid: 'LBA2', verified: true, created_at: iso(AYER - 9 * DAY), last_login: iso(AYER), mail_stage: 'operar', mail_stage_prev: 'deposito', mail_changed_at: iso(AYER), mail_checked_at: iso(AYER) },
      { id: '3', email: 'c@x.com', exchange: 'bingx', uid: '123', verified: true, created_at: iso(AYER - 90 * DAY), mail_stage: 'inactivo', mail_stage_at: iso(NOW - 5 * DAY), mail_checked_at: iso(AYER) },
      { id: '4', email: 'd@x.com', exchange: 'lbank', uid: 'LBA4', verified: false, created_at: iso(AYER) },
      { id: '5', email: 'yo@x.com', exchange: 'lbank', uid: 'LBA666', verified: true, master: true, created_at: iso(AYER), mail_stage: null },
    ];
    const stats = { 'correos:pasadas': 2, 'correos:revisadas': 3, 'emails:auto:uid-1': 2, 'emails:verificacion': 3, 'visitas:paginas': 40, 'visitas:entradas': 12, 'pagina:/': 20, 'pagina:/socios/': 15, 'errores:api': 1, 'errores:api:login': 1 };
    const r = buildReport({ accounts, stats, week: [stats, { 'visitas:entradas': 8 }], now: NOW });
    assert.equal(r.members, 3); // sin la master ni la sin confirmar
    assert.equal(r.unverified, 1);
    assert.equal(r.registered.length, 2);
    assert.equal(r.deposited, 2);
    assert.equal(r.newDeposits.length, 1);
    assert.equal(r.byStage.inactivo, 1);
    assert.equal(r.inactive[0].days, 35);
    assert.equal(r.emails.total, 5);
    assert.equal(r.visits.semana.entradas, 20);
    assert.equal(r.alerts.length, 1); // error de la API (el socio 1 es de ayer: aún no toca revisarlo)
    const email = reportEmail(r);
    assert.match(email.subject, /^⚠️ Informe XZ TRADERS · 23 dic · 2 registros · 1 depósito$/);
    assert.ok(email.html.includes('b@x.com') && !email.html.includes('yo@x.com'));
    assert.ok(!email.html.includes('pass_hash'));
  });

  it('«sin revisar»: solo quien lleva más de 2 días sin revisión, no los recién llegados', () => {
    const H = 3_600_000;
    const member = (id, extra) => ({ id, email: `${id}@x.com`, exchange: 'lbank', uid: `LBA${id}`, verified: true, ...extra });
    const accounts = [
      // Se apuntaron ayer por la noche, después de la revisión de las 17:07: aún no toca.
      member('n1', { created_at: iso(NOW - 10 * H), verified_at: iso(NOW - 10 * H) }),
      member('n2', { created_at: iso(NOW - 9 * H) }),
      // Revisado ayer: bien.
      member('ok', { created_at: iso(NOW - 20 * DAY), mail_checked_at: iso(NOW - 15 * H) }),
      // Justo en el límite de 2 días: todavía bien.
      member('borde', { created_at: iso(NOW - 20 * DAY), mail_checked_at: iso(NOW - 2 * DAY) }),
      // Revisado hace 3 días: aviso.
      member('viejo', { created_at: iso(NOW - 20 * DAY), mail_checked_at: iso(NOW - 3 * DAY) }),
      // Se registró hace 3 días y nunca se revisó: aviso.
      member('nunca', { created_at: iso(NOW - 3 * DAY) }),
      // Registrado hace 5 días pero confirmó el email hace 1: cuenta desde que confirmó.
      member('tarde', { created_at: iso(NOW - 5 * DAY), verified_at: iso(NOW - DAY) }),
      // Sin fechas (no debería pasar): aviso, mejor que callarlo.
      member('raro', {}),
      // La master y las sin confirmar no cuentan.
      member('yo', { master: true, created_at: iso(NOW - 30 * DAY) }),
      { id: 'sc', email: 'sc@x.com', exchange: 'lbank', uid: 'LBAsc', verified: false, created_at: iso(NOW - 30 * DAY) },
    ];
    const r = buildReport({ accounts, stats: { 'correos:pasadas': 2 }, now: NOW });
    assert.deepEqual(r.alerts, ['3 socio(s) llevan más de 2 días sin revisar.']);
    // Si la revisión de correos no se ejecutó, el aviso es ese (no este).
    const r2 = buildReport({ accounts, stats: {}, now: NOW });
    assert.equal(r2.alerts.filter((a) => /sin revisar/.test(a)).length, 0);
    assert.ok(r2.alerts.some((a) => /no se ejecutó/.test(a)));
    // Solo recién llegados: ningún aviso.
    const r3 = buildReport({ accounts: accounts.slice(0, 3), stats: { 'correos:pasadas': 2 }, now: NOW });
    assert.deepEqual(r3.alerts, []);
  });

  it('UID de los registros: validado, con depósito, no referido o sin comprobar', async () => {
    const accounts = [
      { id: 'a', email: 'a@x.com', exchange: 'lbank', uid: 'LBA1', verified: true, created_at: iso(AYER) },
      { id: 'b', email: 'b@x.com', exchange: 'lbank', uid: 'LBA2', verified: true, created_at: iso(AYER) },
      { id: 'c', email: 'c@x.com', exchange: 'lbank', uid: 'LBA3', verified: true, created_at: iso(AYER) },
      { id: 'd', email: 'd@x.com', exchange: 'bingx', uid: '123', verified: false, created_at: iso(AYER), mail_stage: 'uid' },
      { id: 'e', email: 'e@x.com', exchange: 'lbank', uid: 'LBA5', verified: true, created_at: iso(AYER - 30 * DAY) },
    ];
    const results = { LBA1: { ok: true, stats: { deposited: false } }, LBA2: { ok: true, stats: { deposited: true } }, LBA3: { ok: true, stats: { pending: 'not_registered' } } };
    const asked = [];
    const check = async (a) => {
      asked.push(a.uid);
      if (a.uid === '123') throw new Error('sin red');
      return { result: results[a.uid] };
    };
    const uidChecks = await checkNewUids(accounts, { check, now: NOW, sleep: async () => {} });
    assert.deepEqual(asked, ['LBA1', 'LBA2', 'LBA3', '123']); // la cuenta antigua no se pregunta
    const r = buildReport({ accounts, stats: {}, now: NOW, uidChecks });
    assert.deepEqual(Object.fromEntries(r.registered.map((a) => [a.id, a.uidState])), { a: 'ok', b: 'deposito', c: 'not_registered', d: 'not_registered' });
    const { html } = reportEmail(r);
    assert.ok(html.includes('✓ Validado · con depósito') && html.includes('✗ No es referido') && html.includes('2 UID validados'));
    // Sin comprobación ni tarea de correos: «Sin comprobar».
    assert.equal(buildReport({ accounts: [accounts[0]], stats: {}, now: NOW }).registered[0].uidState, 'unknown');
    // Tope de tiempo: para cuando se acaba.
    let t = 0;
    const few = await checkNewUids(accounts, { check, now: NOW, sleep: async () => {}, budgetMs: 10, clock: () => (t += 6) });
    assert.equal(Object.keys(few).length, 1);
    // Un exchange que no contesta no para el informe.
    const slow = await checkNewUids(accounts.slice(0, 1), { check: () => new Promise(() => {}), now: NOW, budgetMs: 20 });
    assert.deepEqual(slow, {});
  });

  it('avisa si la revisión de correos no se ejecutó', () => {
    const r = buildReport({ accounts: [], stats: {}, now: NOW });
    assert.ok(r.alerts.some((a) => a.includes('no se ejecutó')));
    assert.ok(reportEmail(buildReport({ accounts: [], stats: { 'correos:pasadas': 1 }, now: NOW })).html.includes('Todo en orden'));
  });

  it('de principio a fin: la revisión cuenta, el informe lo lee y se manda a REPORT_TO', async () => {
    const accounts = memoryAccounts();
    const a = await accounts.insert({ email: 'a@x.com', exchange: 'lbank', uid: 'LBA1' });
    await accounts.update(a.id, { verified: true });
    const stats = memoryStats();
    await runMailJob({ env, accounts, mailer: async () => {}, check: async () => ({ result: { ok: true, stats: { pending: 'not_registered' } } }), stats, now: () => AYER, pauseMs: 0, sleep: async () => {} });
    const sent = [];
    const r = await sendReport({ env, accounts, stats, mailer: async (m) => sent.push(m), now: NOW });
    assert.equal(r.job.pasadas, 1);
    assert.equal(r.byStage.uid, 1);
    assert.equal(sent[0].to, 'dueño@example.com');
    assert.deepEqual(sent[0].attachments, []); // sin solicitudes de cashback, sin Excel
    assert.ok(sent[0].html.includes('Aún no hay solicitudes'));

    // Con una solicitud pendiente: el Excel adjunto y el aviso en el asunto.
    await accounts.update(a.id, { cb_estado: 'pendiente', cb_solicitado_at: new Date(AYER).toISOString(), cb_datos: { deposito: true, volTotal: 1000 } });
    const sent2 = [];
    const r2 = await sendReport({ env, accounts, stats, mailer: async (m) => sent2.push(m), now: NOW });
    assert.deepEqual(r2.cashback, { total: 1, pendientes: 1, aprobados: 0, rechazados: 0, ayer: 1 });
    assert.equal(sent2[0].attachments.length, 1);
    assert.match(sent2[0].attachments[0].filename, /^cashback-solicitudes-\d{4}-\d{2}-\d{2}\.xlsx$/);
    assert.equal(Buffer.from(sent2[0].attachments[0].content, 'base64').readUInt32LE(0), 0x04034b50); // un ZIP (xlsx)
    assert.match(sent2[0].subject, /1 cashback por aprobar/);
  });
});

describe('visitas', () => {
  it('limpia la ruta y no cuenta bots ni rutas raras', async () => {
    assert.equal(visitPath('/socios/noticias'), '/socios/noticias/');
    assert.equal(visitPath('/?utm=1'), '/');
    assert.equal(visitPath('https://otra.com/'), null);
    assert.equal(visitPath('/<script>'), null);
    const stats = memoryStats();
    const post = (body, ua = 'Mozilla/5.0 (iPhone) Safari') => handleApi(new Request('https://api.test/api/visita', { method: 'POST', headers: { 'User-Agent': ua, Origin: 'https://xztraders.com' }, body: JSON.stringify(body) }), env, { stats, now: NOW });
    assert.equal((await post({ p: '/', e: true })).status, 204);
    await post({ p: '/socios/', e: false });
    await post({ p: '/' }, 'Googlebot/2.1');
    await post({ p: '/<x>' });
    assert.deepEqual(await stats.day(madridDay(NOW)), { 'visitas:paginas': 2, 'visitas:publicas': 1, 'visitas:entradas': 1, 'pagina:/': 1, 'visitas:socios': 1, 'pagina:/socios/': 1 });
    // Pasos del registro guiado: solo su contador (y nada con pasos raros).
    await post({ p: '/empezar/', f: 'uid' });
    await post({ p: '/empezar/', f: 'hack' });
    const day = await stats.day(madridDay(NOW));
    assert.equal(day['embudo:uid'], 1);
    assert.equal(day['embudo:hack'], undefined);
    assert.equal(day['visitas:paginas'], 3); // el paso raro cuenta como visita normal de /empezar/
    const r = buildReport({ accounts: [], stats: day, now: NOW + 86_400_000 });
    assert.deepEqual(r.funnel.find(([n]) => n === 'Llegaron al formulario'), ['Llegaron al formulario', 1]);
  });

  it('los errores del servidor también se cuentan', async () => {
    const stats = memoryStats();
    await handleApi(new Request('https://api.test/api/registro', { method: 'POST', body: '{}' }), { SESSION_SECRET: 's'.repeat(40) }, { stats, now: NOW });
    const d = await stats.day(madridDay(NOW));
    assert.equal(d['errores:api'], 1);
    assert.equal(d['errores:api:registro'], 1);
  });
});

// Más completo (lo pidió el dueño el 29-12-2026): el dinero de los socios
// (depósitos, los grandes), quién perdió o ganó dinero operando y las
// posibles liquidaciones de SUS socios (estimado con el saldo: ningún
// exchange lo da), su volumen de ayer y el precio de BTC, ETH y SOL.
describe('informe diario: dinero de los socios, pérdidas y liquidaciones', () => {
  const day = '2026-12-23';
  const hoy = '2026-12-24';
  const acc = (id, email, extra = {}) => ({ id, email, exchange: 'lbank', uid: `LBA${id}`, verified: true, created_at: iso(AYER - 9 * DAY), mail_stage: 'activo', mail_checked_at: iso(AYER), ...extra });
  const accounts = [acc('1', 'ballena@x.com', { alias: 'Ballena' }), acc('2', 'b@x.com', { exchange: 'bingx', uid: '87654321' }), acc('3', 'c@x.com'), acc('4', 'd@x.com')];
  const w = (a) => ({ id: a.id, email: a.email, alias: a.alias, exchange: a.exchange, uid: a.uid });
  const money = {
    ok: true, socios: 4, leidos: 4, fallos: 0, sinTiempo: 0, desdeSaldos: NOW - DAY,
    depositos: [{ ...w(accounts[0]), amount: 2500, asset: 'USDT', grande: true }, { ...w(accounts[1]), amount: 150, asset: 'USDC', grande: false }],
    saldos: [
      { ...w(accounts[0]), antes: 1000, ahora: 3100, cambio: 2100, depositado: 2500 }, // operó: −400
      { ...w(accounts[1]), antes: 600, ahora: 30, cambio: -570, depositado: 150 }, // operó: −720 de 750: posible liquidación
      { ...w(accounts[2]), antes: 400, ahora: 520, cambio: 120, depositado: 0 }, // operó: +120
      { ...w(accounts[3]), antes: 3000, ahora: 200, cambio: -2800, depositado: 0 }, // no operó: posible retirada
    ],
    total: { ahora: 3850, antes: 5000, ahoraComparable: 3850 },
  };
  const market = { precios: [{ coin: 'BTC', open: 48000, close: 49200, high: 49500, low: 47700, cambio: 2.5 }], fallos: 0 };
  const volume = { ok: true, byId: new Map([['1', { perDay: { [day]: 90_000 } }], ['2', { perDay: { [hoy]: 10_000 } }], ['3', { perDay: { [day]: 500 } }]]) };

  it('en el email: quién perdió (posibles liquidaciones marcadas), quién ganó, posibles retiradas, depósitos, volumen y mercado', () => {
    const r = buildReport({ accounts, stats: { 'correos:pasadas': 1, 'vigilancia:pasadas': 1 }, now: NOW, money, market, volume });
    assert.deepEqual(r.resultados.perdidas.map((p) => [p.id, p.resultado, p.liquidacion]), [['2', -720, true], ['1', -400, false]]);
    assert.deepEqual(r.resultados.ganancias.map((p) => [p.id, p.resultado]), [['3', 120]]);
    assert.deepEqual(r.resultados.retiradas.map((p) => p.id), ['4']);
    assert.deepEqual([r.volume.total, r.volume.operaron], [90_500, 2]);
    const { subject, html, text } = reportEmail(r);
    assert.match(subject, /💰 1 depósito grande · ⚠️ 1 posible liquidación · 📉 2 perdieron dinero/);
    assert.match(html, /Perdieron dinero operando \(estimado\)/);
    assert.match(html, /⚠️ POSIBLE LIQUIDACIÓN · b@x\.com · BingX 87654321 · saldo 600 → 30 \(\+150 dep\.\)/);
    assert.match(html, />−720 USDT</);
    assert.match(html, /−1120 USDT en total/);
    assert.match(html, /Ganaron dinero operando/);
    assert.match(html, /\+120 USDT/);
    assert.match(html, /Bajó el saldo sin operar \(posible retirada\)/);
    assert.match(html, /3000 → 200/);
    assert.match(html, /💰 Ballena · ballena@x\.com · LBANK LBA1/);
    assert.match(html, /no dan por la API las ganancias, las pérdidas, las liquidaciones ni las retiradas/);
    assert.match(html, /⚠️ Liquidaciones estimadas/);
    assert.match(html, /Liquidaciones ayer/);
    assert.match(html, /≈ −720 USDT/);
    assert.match(html, /Mercado ayer/);
    assert.match(html, /49\.200/);
    assert.doesNotMatch(html, /OKX\)|Liquidado|liquidación más grande/, 'ya no salen las liquidaciones del mercado');
    assert.match(text, /POSIBLE LIQUIDACIÓN b@x\.com: -720 USDT/);
    assert.match(text, /Ganaron \(estimado\): c@x\.com: \+120 USDT/);
    assert.match(text, /Depósitos ayer: 2 \(GRANDE Ballena: 2500 USDT/);
  });

  it('sin volumen (no se sabe quién operó): las bajadas salen como pérdidas «o retirada»', () => {
    const r = buildReport({ accounts, stats: {}, now: NOW, money, market: null, volume: null });
    assert.deepEqual(r.resultados.perdidas.map((p) => [p.id, p.incierto]), [['4', true], ['2', true], ['1', true]]);
    assert.deepEqual(r.resultados.retiradas, []);
    const { html } = reportEmail(r);
    assert.match(html, /\(o retirada\)/);
    assert.match(html, /Hoy no se pudo saber quién operó/);
  });

  it('el primer día: «desde mañana»; sin datos de los exchanges, lo dice; los socios sin leer, en «Revisar»', () => {
    const first = { ...money, saldos: money.saldos.map((s) => ({ ...s, antes: null, cambio: null })), total: { ahora: 3850, antes: null, ahoraComparable: 0 } };
    const r = buildReport({ accounts, stats: {}, now: NOW, money: first, volume });
    assert.match(reportEmail(r).html, /desde mañana/);
    assert.doesNotMatch(reportEmail(r).subject, /perdieron|liquidaci/);
    const none = reportEmail(buildReport({ accounts, stats: {}, now: NOW }));
    assert.match(none.html, /Hoy no se pudo mirar con los exchanges/);
    assert.doesNotMatch(none.subject, /💰|📉|⚠️ \d/);
    const r2 = buildReport({ accounts, stats: {}, now: NOW, money: { ...money, fallos: 1, sinTiempo: 1, depositos: [] } });
    assert.ok(r2.alerts.some((a) => /dinero de 2 socio/.test(a)));
    assert.match(reportEmail(r2).html, /Ningún depósito ayer/);
  });

  it('sendReport lo junta todo (exchanges, OKX y el volumen guardado); sin fetchImpl no pregunta fuera', async () => {
    const accs = memoryAccounts();
    const a = await accs.insert({ email: 'z@x.com', exchange: 'lbank', uid: 'LBA0ZZZ' });
    await accs.update(a.id, { verified: true, mail_stage: 'activo' });
    const asked = [];
    const fetchImpl = async (url) => {
      const u = new URL(url);
      asked.push(u.host);
      if (u.host.includes('okx')) return Response.json({ code: '0', data: [] });
      if (u.pathname.endsWith('/invite/user/info')) return Response.json({ result: true, error_code: 0, data: { currencyTotalFeeAmt: '1200', contractTotalFeeAmt: '0' } });
      return Response.json({ result: true, error_code: 0, data: [{ assetNum: '1500', assetCode: 'USDT', status: 'Completed', createTime: AYER }] });
    };
    const m = new Map();
    const store = { get: async (k) => m.get(k) ?? null, set: async (k, v) => m.set(k, v) };
    const sent = [];
    const r = await sendReport({ env: { ...env, LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' }, accounts: accs, stats: memoryStats(), mailer: async (x) => sent.push(x), now: NOW, store, fetchImpl, sleep: async () => {} });
    assert.deepEqual(r.money.depositos.map((d) => [d.amount, d.grande]), [[1500, true]]);
    assert.ok(asked.includes('www.okx.com') && asked.some((h) => h.includes('lbank')));
    assert.match(sent[0].subject, /💰 1 depósito grande/);
    assert.ok(m.has('v1/informe/saldos'), 'guarda los saldos para mañana');
    // El primer día no hay con qué comparar: no guarda el día, pero sale el mes (vacío).
    assert.equal(r.mes.dias.length, 0);
    assert.ok(!m.get('v1/informe/liquidaciones'));
    const sent2 = [];
    const r2 = await sendReport({ env, accounts: accs, stats: memoryStats(), mailer: async (x) => sent2.push(x), now: NOW });
    assert.equal(r2.money, null);
    assert.equal(r2.market, null);
  });

  it('liquidaciones del mes en el email: ayer, el acumulado y día a día; sendReport guarda el día', async () => {
    const mes = { mes: '2026-12', dias: [{ day: '2026-12-21', liquidaciones: 2, liquidado: 1500 }, { day: '2026-12-22', liquidaciones: 0, liquidado: 0 }, { day: '2026-12-23', liquidaciones: 1, liquidado: 720 }], total: { liquidaciones: 3, liquidado: 2220, perdidas: 6, perdido: 4100, ganancias: 2, ganado: 300 } };
    const r = { ...buildReport({ accounts, stats: {}, now: NOW, money, volume }), mes };
    const { html, text } = reportEmail(r);
    assert.match(html, /Liquidaciones en diciembre/);
    assert.match(html, /≈ −2220 USDT · 3 días medidos/);
    assert.match(html, /Pérdidas en diciembre \(con y sin liquidación\): <b>6<\/b> · ≈ −4100 USDT/);
    assert.match(html, /23\/12.*?−720 USDT/s);
    assert.match(html, /Total diciembre/);
    assert.match(html, /Se mide desde el 21 de diciembre/);
    assert.ok(html.indexOf('23/12') < html.indexOf('21/12'), 'el día más reciente, primero');
    assert.match(text, /Liquidaciones estimadas: ayer 1 · en diciembre 3 \(−2220 USDT, 3 días medidos\)/);
    // Mes completo desde el día 1: sin la nota.
    assert.doesNotMatch(reportEmail({ ...r, mes: { ...mes, dias: [{ day: '2026-12-01', liquidaciones: 0, liquidado: 0 }] } }).html, /Se mide desde/);
    // Sin almacén: sin mes, el informe sale igual.
    assert.match(reportEmail({ ...r, mes: undefined }).html, /Liquidaciones en el mes/);
  });

  it('sendReport con saldo anterior: guarda las liquidaciones del día y las suma al mes', async () => {
    const accs = memoryAccounts();
    const a = await accs.insert({ email: 'liq@x.com', exchange: 'lbank', uid: 'LBA0LIQ' });
    await accs.update(a.id, { verified: true, mail_stage: 'activo' });
    const m = new Map([['v1/informe/saldos', { at: AYER - 2 * 3_600_000, saldos: { [a.id]: 1000 } }], ['v1/informe/liquidaciones', { dias: { '2026-12-20': { liquidaciones: 2, liquidado: 800, perdidas: 2, perdido: 800, ganancias: 0, ganado: 0 } } }]]);
    const store = { get: async (k) => m.get(k) ?? null, set: async (k, v) => m.set(k, v) };
    const fetchImpl = async (url) => {
      const u = new URL(url);
      if (u.host.includes('okx')) return Response.json({ code: '0', data: [] });
      if (u.pathname.endsWith('/invite/user/info')) return Response.json({ result: true, error_code: 0, data: { currencyTotalFeeAmt: '100', contractTotalFeeAmt: '0' } });
      return Response.json({ result: true, error_code: 0, data: [] });
    };
    // Sin volumen guardado no se sabe quién operó: la bajada cuenta como pérdida (o retirada) y como posible liquidación.
    const r = await sendReport({ env: { ...env, LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' }, accounts: accs, stats: memoryStats(), mailer: async () => {}, now: NOW, store, fetchImpl, sleep: async () => {} });
    assert.deepEqual([r.mes.total.liquidaciones, r.mes.total.liquidado], [3, 1700]);
    assert.deepEqual(m.get('v1/informe/liquidaciones').dias[day], { liquidaciones: 1, liquidado: 900, perdidas: 1, perdido: 900, ganancias: 0, ganado: 0 });
    // Si falla el almacén al sumar el mes, el informe sale igual.
    const broken = { get: async (k) => { if (k === 'v1/informe/liquidaciones') throw new Error('caído'); return m.get(k) ?? null; }, set: async (k, v) => m.set(k, v) };
    const sent = [];
    const r2 = await sendReport({ env: { ...env, LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' }, accounts: accs, stats: memoryStats(), mailer: async (x) => sent.push(x), now: NOW, store: broken, fetchImpl, sleep: async () => {} });
    assert.equal(r2.mes, undefined);
    assert.equal(sent.length, 1);
  });
});
