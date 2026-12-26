// Registro guiado (/empezar/): qué se cuenta en cada paso (con el exchange),
// los errores del formulario, los que vuelven, la confirmación del email y
// cómo sale en el informe diario y en la administración (src/informe.js).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FUNNEL_ERRORS, FUNNEL_STEPS, handleApi } from '../src/handler.js';
import { memoryAccounts, newToken, tokenHash } from '../src/cuentas.js';
import { madridDay, memoryStats } from '../src/estadisticas.js';
import { buildReport, funnelReport, funnelText, liveStats, reportEmail } from '../src/informe.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 26, 12); // 13:00 en Madrid
const TODAY = madridDay(NOW);
const env = { SESSION_SECRET: 's'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const UA = 'Mozilla/5.0 (iPhone) Safari';

function beacon(stats) {
  return (body, ua = UA) =>
    handleApi(new Request('https://api.test/api/visita', { method: 'POST', headers: { 'User-Agent': ua, Origin: 'https://xztraders.com' }, body: JSON.stringify(body) }), env, { stats, now: NOW });
}
const embudo = (day) => Object.fromEntries(Object.entries(day).filter(([k]) => k.startsWith('embudo:')));

describe('embudo: lo que manda la web (/api/visita)', () => {
  it('cada paso cuenta en total y por exchange', async () => {
    const stats = memoryStats();
    const post = beacon(stats);
    for (const f of ['bienvenida', 'exchange']) assert.equal((await post({ p: '/empezar/', f })).status, 204);
    await post({ p: '/empezar/', f: 'elige', x: 'lbank' });
    await post({ p: '/empezar/', f: 'elige', x: 'bingx' });
    await post({ p: '/empezar/', f: 'elige', x: 'lbank' });
    await post({ p: '/empezar/', f: 'enlace', x: 'lbank' });
    await post({ p: '/empezar/', f: 'ya-tengo', x: 'bingx' });
    await post({ p: '/empezar/', f: 'uid', x: 'lbank' });
    await post({ p: '/empezar/', f: 'datos', x: 'lbank' });
    await post({ p: '/empezar/', f: 'intento', x: 'lbank' });
    await post({ p: '/empezar/', f: 'enviado', x: 'lbank' });
    await post({ p: '/empezar/', f: 'vuelve', x: 'bingx' });
    assert.deepEqual(embudo(await stats.day(TODAY)), {
      'embudo:bienvenida': 1,
      'embudo:exchange': 1,
      'embudo:elige': 3,
      'embudo:elige:lbank': 2,
      'embudo:elige:bingx': 1,
      'embudo:enlace': 1,
      'embudo:enlace:lbank': 1,
      'embudo:ya-tengo': 1,
      'embudo:ya-tengo:bingx': 1,
      'embudo:uid': 1,
      'embudo:uid:lbank': 1,
      'embudo:datos': 1,
      'embudo:datos:lbank': 1,
      'embudo:intento': 1,
      'embudo:intento:lbank': 1,
      'embudo:enviado': 1,
      'embudo:enviado:lbank': 1,
      'embudo:vuelve': 1,
      'embudo:vuelve:bingx': 1,
    });
    // Un paso del embudo no es una visita de página.
    assert.equal((await stats.day(TODAY))['visitas:paginas'], undefined);
  });

  it('exchange raro: cuenta el paso, sin inventar exchanges', async () => {
    const stats = memoryStats();
    const post = beacon(stats);
    for (const x of ['binance', 'LBANK', '', null, 5, { a: 1 }, '__proto__']) await post({ p: '/empezar/', f: 'uid', x });
    assert.deepEqual(embudo(await stats.day(TODAY)), { 'embudo:uid': 7 });
  });

  it('errores: por código; los desconocidos como «otro»; sin exchange', async () => {
    const stats = memoryStats();
    const post = beacon(stats);
    for (const c of FUNNEL_ERRORS) await post({ p: '/empezar/', f: 'error', c, x: 'lbank' });
    await post({ p: '/empezar/', f: 'error', c: 'hack<script>' });
    await post({ p: '/empezar/', f: 'error' });
    const d = embudo(await stats.day(TODAY));
    for (const c of FUNNEL_ERRORS.filter((k) => k !== 'otro')) assert.equal(d[`embudo:error:${c}`], 1, c);
    assert.equal(d['embudo:error:otro'], 3);
    assert.equal(d['embudo:error'], undefined); // no hay total suelto de errores
    assert.ok(!Object.keys(d).some((k) => k.includes('hack') || k.endsWith(':lbank')));
  });

  it('la web no puede contar «confirmado» (eso es del servidor) ni pasos inventados', async () => {
    const stats = memoryStats();
    const post = beacon(stats);
    await post({ p: '/empezar/', f: 'confirmado', x: 'lbank' });
    await post({ p: '/empezar/', f: 'hack', x: 'lbank' });
    await post({ p: '/empezar/', f: 'toString' });
    assert.deepEqual(embudo(await stats.day(TODAY)), {});
    assert.ok(!FUNNEL_STEPS.includes('confirmado'));
  });

  it('los bots no cuentan', async () => {
    const stats = memoryStats();
    const post = beacon(stats);
    await post({ p: '/empezar/', f: 'elige', x: 'lbank' }, 'Googlebot/2.1');
    await post({ p: '/empezar/', f: 'error', c: 'email_taken' }, 'curl/8.0');
    await post({ p: '/empezar/', f: 'uid', x: 'bingx' }, 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36');
    await post({ p: '/empezar/', f: 'uid', x: 'bingx' }, '');
    assert.deepEqual(embudo(await stats.day(TODAY)), {});
  });

  it('cuerpo roto o enorme: 204 y nada contado', async () => {
    const stats = memoryStats();
    const raw = (body) => handleApi(new Request('https://api.test/api/visita', { method: 'POST', headers: { 'User-Agent': UA, Origin: 'https://xztraders.com' }, body }), env, { stats, now: NOW });
    assert.equal((await raw('{no es json')).status, 204);
    assert.equal((await raw(JSON.stringify({ f: 'elige', x: 'lbank', pad: 'x'.repeat(5000) }))).status, 204);
    assert.deepEqual(embudo(await stats.day(TODAY)), {});
  });
});

describe('embudo: «Confirmaron el email» lo cuenta el servidor', () => {
  for (const exchange of ['lbank', 'bingx']) {
    it(`al confirmar el email (${exchange})`, async () => {
      const stats = memoryStats();
      const accounts = memoryAccounts();
      const token = newToken();
      await accounts.insert({ email: `a-${exchange}@example.com`, exchange, uid: exchange === 'bingx' ? '123456' : 'LBA000AAA', pass_hash: 'x', verify_hash: tokenHash(token), verify_exp: new Date(NOW + DAY).toISOString() });
      const fullEnv = { ...env, SUPABASE_URL: 'mem', SUPABASE_SERVICE_KEY: 'mem', RESEND_API_KEY: 'mem', LBANK_API_KEY: 'k', LBANK_API_SECRET: 's' };
      const fetchImpl = async () => Response.json({ result: 'true', error_code: 0, data: { inviteResult: false }, ts: 1 });
      await handleApi(new Request('https://api.test/api/verificar', { method: 'POST', headers: { Origin: 'https://xztraders.com', 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }), fullEnv, { stats, accounts, now: NOW, fetchImpl, mailer: async () => {} });
      const d = await stats.day(TODAY);
      assert.equal(d['embudo:confirmado'], 1);
      assert.equal(d[`embudo:confirmado:${exchange}`], 1);
      assert.equal(d.verificaciones, 1);
    });
  }

  it('con un token malo no cuenta', async () => {
    const stats = memoryStats();
    const fullEnv = { ...env, SUPABASE_URL: 'mem', SUPABASE_SERVICE_KEY: 'mem', RESEND_API_KEY: 'mem' };
    await handleApi(new Request('https://api.test/api/verificar', { method: 'POST', headers: { Origin: 'https://xztraders.com' }, body: JSON.stringify({ token: newToken() }) }), fullEnv, { stats, accounts: memoryAccounts(), now: NOW });
    assert.equal((await stats.day(TODAY))['embudo:confirmado'], undefined);
  });
});

// Un día de ejemplo: 10 abren, 8 eligen (6 LBANK, 2 BingX), 3 se quedan sin formulario…
const DIA = {
  'embudo:bienvenida': 10,
  'embudo:exchange': 9,
  'embudo:elige': 8,
  'embudo:elige:lbank': 6,
  'embudo:elige:bingx': 2,
  'embudo:enlace': 4,
  'embudo:enlace:lbank': 3,
  'embudo:enlace:bingx': 1,
  'embudo:ya-tengo': 2,
  'embudo:ya-tengo:lbank': 2,
  'embudo:uid': 5,
  'embudo:uid:lbank': 4,
  'embudo:uid:bingx': 1,
  'embudo:datos': 4,
  'embudo:datos:lbank': 4,
  'embudo:intento': 4,
  'embudo:intento:lbank': 4,
  'embudo:enviado': 3,
  'embudo:enviado:lbank': 3,
  'embudo:confirmado': 2,
  'embudo:confirmado:lbank': 2,
  'embudo:vuelve': 2,
  'embudo:vuelve:lbank': 1,
  'embudo:vuelve:bingx': 1,
  'embudo:error:email_taken': 1,
  'embudo:error:password_short': 3,
};

describe('embudo: el resumen (funnelReport)', () => {
  it('pasos en orden, total, por exchange, % que sigue y los 7 días', () => {
    const e = funnelReport(DIA, [DIA, { 'embudo:bienvenida': 5, 'embudo:enviado': 2 }]);
    assert.deepEqual(e.rows.map((r) => r.key), ['bienvenida', 'exchange', 'elige', 'enlace', 'ya-tengo', 'uid', 'datos', 'intento', 'enviado', 'confirmado']);
    const by = Object.fromEntries(e.rows.map((r) => [r.key, r]));
    assert.deepEqual([by.elige.total, by.elige.lbank, by.elige.bingx], [8, 6, 2]);
    assert.equal(by.bienvenida.sigue, null); // el primero no tiene paso anterior
    assert.equal(by.exchange.sigue, 90);
    assert.equal(by.elige.sigue, 89); // 8 de 9
    // Los desvíos (↳) se miden contra «Eligieron exchange».
    assert.equal(by.enlace.sigue, 50);
    assert.equal(by['ya-tengo'].sigue, 25);
    // El formulario se mide contra «Eligieron exchange», no contra los desvíos.
    assert.equal(by.uid.sigue, 63); // 5 de 8
    assert.equal(by.enviado.sigue, 75);
    assert.equal(by.confirmado.sigue, 67);
    assert.equal(by.bienvenida.semana, 15);
    assert.equal(by.enviado.semana, 5);
    assert.deepEqual(e.exchanges, [['LBANK', 6], ['BingX', 2]]);
    assert.deepEqual(e.vuelven, { total: 2, lbank: 1, bingx: 1 });
  });

  it('dónde se queda más gente: el salto que más pierde', () => {
    const e = funnelReport(DIA);
    assert.deepEqual(e.stuck, { from: 'Eligieron exchange', to: 'Llegaron al formulario', lost: 3, of: 8 });
    assert.equal(funnelText(e), 'Donde más gente se queda: entre «Eligieron exchange» y «Llegaron al formulario» (3 de 8 no siguieron).');
  });

  it('errores: con nombre claro, de más a menos y sin los que no pasaron', () => {
    assert.deepEqual(funnelReport(DIA).errors, [['Contraseña de menos de 8 caracteres', 3], ['El email ya tenía cuenta', 1]]);
  });

  it('día vacío: ceros, sin % y «nadie se quedó a medias»', () => {
    const e = funnelReport({});
    assert.ok(e.rows.every((r) => r.total === 0 && r.lbank === 0 && r.bingx === 0 && r.sigue === null && r.semana === 0));
    assert.equal(e.stuck, null);
    assert.deepEqual(e.errors, []);
    assert.equal(funnelText(e), 'Nadie se quedó a medias.');
  });

  it('llegan con el exchange elegido (?ex=): más en «elige» que en el paso anterior no es un atasco', () => {
    const e = funnelReport({ 'embudo:exchange': 2, 'embudo:elige': 5, 'embudo:elige:bingx': 5, 'embudo:uid': 5, 'embudo:datos': 5, 'embudo:intento': 5, 'embudo:enviado': 5, 'embudo:confirmado': 5 });
    assert.equal(e.rows.find((r) => r.key === 'elige').sigue, 250);
    assert.equal(e.stuck, null);
  });

  it('empate: se queda con el primer salto', () => {
    const e = funnelReport({ 'embudo:bienvenida': 4, 'embudo:exchange': 2, 'embudo:elige': 0 });
    assert.deepEqual([e.stuck.from, e.stuck.to, e.stuck.lost], ['Abrieron «Entrar gratis»', 'Pasaron a elegir exchange', 2]);
  });
});

describe('embudo: en el informe diario', () => {
  const report = () => buildReport({ accounts: [], stats: DIA, week: [DIA, { 'embudo:enviado': 4 }], now: NOW + DAY });

  it('el email: qué exchange eligen, la tabla por exchange, el atasco, los errores y los que vuelven', () => {
    const { html, text } = reportEmail(report());
    assert.match(html, /Eligieron LBANK/);
    assert.match(html, /75 % de los que eligieron/);
    assert.match(html, /Eligieron BingX/);
    assert.match(html, /25 % de los que eligieron/);
    assert.match(html, /Crearon cuenta/);
    assert.match(html, /7 en 7 días/);
    for (const h of ['Paso', 'Ayer', 'LBANK', 'BingX', 'Sigue']) assert.ok(html.includes(`>${h}</td>`), h);
    assert.match(html, /Llegaron al formulario/);
    assert.match(html, /Confirmaron el email/);
    assert.match(html, /63 %/);
    assert.match(html, /Donde más gente se queda: entre «Eligieron exchange» y «Llegaron al formulario» \(3 de 8 no siguieron\)/);
    assert.match(html, /Por qué no pudieron crear la cuenta/);
    assert.match(html, /Contraseña de menos de 8 caracteres/);
    assert.match(html, /Volvieron para seguir donde lo dejaron: 2 \(LBANK 1 · BingX 1\)/);
    assert.match(text, /Registro guiado: eligieron LBANK 6 · BingX 2 · Abrieron «Entrar gratis»: 10/);
    assert.match(text, /Abrieron el enlace del exchange: 4/); // sin la flecha en el texto
    assert.match(text, /Donde más gente se queda/);
    assert.match(text, /Errores al crear la cuenta: Contraseña de menos de 8 caracteres \(3\), El email ya tenía cuenta \(1\)/);
  });

  it('sin errores: no sale la sección de errores', () => {
    const { html, text } = reportEmail(buildReport({ accounts: [], stats: { 'embudo:bienvenida': 1 }, now: NOW + DAY }));
    assert.doesNotMatch(html, /Por qué no pudieron crear la cuenta/);
    assert.doesNotMatch(text, /Errores al crear la cuenta/);
    assert.match(html, /nadie eligió todavía/);
  });

  it('sin datos personales en el embudo del email', () => {
    const { html } = reportEmail(report());
    const part = html.slice(html.indexOf('Registro guiado ayer'), html.indexOf('Visitas ayer'));
    assert.doesNotMatch(part, /@|LBA\d/);
  });
});

describe('embudo: en la administración (estadísticas en directo)', () => {
  it('embudoDetalle: pasos, atasco, errores, exchanges, los que vuelven y los 7 días', async () => {
    const stats = memoryStats();
    await stats.add(DIA, NOW);
    await stats.add({ 'embudo:enviado': 2 }, NOW - DAY);
    const e = await liveStats({ accounts: memoryAccounts(), stats, now: NOW, when: 'hoy' });
    // Lo de antes sigue (la lista sencilla de la administración).
    assert.deepEqual(e.embudo[0], ['Abrieron «Entrar gratis»', 10]);
    const d = e.embudoDetalle;
    assert.equal(d.pasos.length, 10);
    assert.equal(d.pasos.find((p) => p.key === 'enviado').semana, 5);
    assert.match(d.atasco, /Eligieron exchange/);
    assert.deepEqual(d.exchanges, [['LBANK', 6], ['BingX', 2]]);
    assert.equal(d.errores.length, 2);
    assert.deepEqual(d.vuelven, { total: 2, lbank: 1, bingx: 1 });
  });
});
