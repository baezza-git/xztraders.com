// Usuario de Telegram del socio (opcional): lo pidió el dueño el 29-12-2026.
// Se pide en el popup del alias y en Mi perfil; se guarda en Supabase
// (socios.telegram) para poder escribirle. Oculto: solo lo ven el socio y el
// dueño (administración), nunca el Ranking ni otros socios.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { memoryAccounts } from '../src/cuentas.js';
import { cleanTelegram } from '../src/perfil.js';
import { adminPanel } from '../src/panel.js';
import { rankingAccounts } from '../src/ranking.js';
import { buildReport, reportEmail } from '../src/informe.js';
import { cashbackWorkbook } from '../src/solicitudes.js';
import { estimateResults } from '../src/dinero.js';
import { inflateRawSync } from 'node:zlib';

const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_KEY: 'service', RESEND_API_KEY: 're_test' };
const NOW = Date.UTC(2026, 11, 29, 12);
let accounts, account, token, lines;

const api = (method, body, { tok = token, acc = accounts } = {}) =>
  handleApi(
    new Request('https://xztraders-socios.netlify.app/api/perfil', { method, headers: { 'Content-Type': 'application/json', Origin: 'https://xztraders.com', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    ENV,
    { now: NOW, accounts: acc, photoStore: null, mailer: async () => {}, ip: '7.7.7.7' }
  ).then(async (r) => ({ status: r.status, ...(await r.json()) }));

beforeEach(async () => {
  resetState();
  accounts = memoryAccounts();
  account = await accounts.insert({ email: 'socio@example.com', pass_hash: 'h', exchange: 'lbank', uid: 'LBA000SOCIO', verified: true });
  token = createSession({ uid: 'LBA000SOCIO', acc: account.id, stats: {} }, ENV.SESSION_SECRET, NOW);
  lines = [];
  for (const k of ['log', 'warn', 'error']) mock.method(console, k, (l) => typeof l === 'string' && l.startsWith('{') && lines.push(JSON.parse(l)));
});
afterEach(() => mock.restoreAll());

describe('Telegram: limpiar lo que escribe el socio (cleanTelegram)', () => {
  it('con o sin @, con espacios o con el enlace t.me: siempre «@nombre»', () => {
    assert.equal(cleanTelegram('@tu_usuario'), '@tu_usuario');
    assert.equal(cleanTelegram('  TuUsuario9 '), '@TuUsuario9');
    assert.equal(cleanTelegram('https://t.me/tu_usuario'), '@tu_usuario');
    assert.equal(cleanTelegram('t.me/tu_usuario/'), '@tu_usuario');
    assert.equal(cleanTelegram('http://telegram.me/tu_usuario'), '@tu_usuario');
  });
  it('vacío → sin Telegram; lo que no cumple las reglas de Telegram → no vale', () => {
    for (const v of ['', '   ', '@', null, undefined]) assert.equal(cleanTelegram(v), null, String(v));
    for (const v of ['@abcd', '@' + 'a'.repeat(33), '@9empieza', '@_raya', '@con espacio', '@ñandú', '@a-b-c-d', '<script>', '@hola@mail', 'https://evil.com/user', 42, {}]) assert.equal(cleanTelegram(v), undefined, String(v));
    assert.equal(cleanTelegram('@abcde'), '@abcde', '5 es el mínimo');
    assert.equal(cleanTelegram('@' + 'a'.repeat(32)), '@' + 'a'.repeat(32), '32 es el máximo');
  });
});

describe('Telegram: guardar (POST /api/perfil)', () => {
  it('desde el popup, junto con el alias: se guarda en la base de datos y el socio lo ve en su perfil', async () => {
    const r = await api('POST', { accion: 'alias', alias: 'Toro', telegram: 't.me/toro_trader' });
    assert.equal(r.status, 200);
    assert.equal(r.perfil.alias, 'Toro');
    assert.equal(r.perfil.telegram, '@toro_trader');
    assert.equal((await accounts.byId(account.id)).telegram, '@toro_trader');
    assert.equal((await api('GET')).perfil.telegram, '@toro_trader');
    const l = lines.find((x) => x.evento === 'perfil_telegram');
    assert.deepEqual([l.nivel, l.accion], ['info', 'guardado']);
    assert.doesNotMatch(JSON.stringify(lines), /toro_trader/, 'el usuario no va al registro');
  });
  it('el popup sin Telegram no toca el que ya tenía', async () => {
    await accounts.update(account.id, { telegram: '@ya_tenia' });
    const r = await api('POST', { accion: 'alias', alias: 'Toro' });
    assert.equal(r.perfil.telegram, '@ya_tenia');
    assert.equal(lines.filter((x) => x.evento === 'perfil_telegram').length, 0);
  });
  it('Telegram mal en el popup: 400 bad_telegram y no se guarda nada (ni el alias)', async () => {
    const r = await api('POST', { accion: 'alias', alias: 'Toro', telegram: '@no' });
    assert.deepEqual([r.status, r.code], [400, 'bad_telegram']);
    const saved = await accounts.byId(account.id);
    assert.equal(saved.alias, undefined);
    assert.equal(saved.telegram, undefined);
  });
  it('alias repetido con Telegram: alias_taken y el Telegram tampoco se guarda', async () => {
    await accounts.insert({ email: 'otro@example.com', pass_hash: 'h', exchange: 'lbank', uid: 'LBA000OTRO', verified: true, alias: 'Toro' });
    const r = await api('POST', { accion: 'alias', alias: 'toro', telegram: '@toro_trader' });
    assert.deepEqual([r.status, r.code], [409, 'alias_taken']);
    assert.equal((await accounts.byId(account.id)).telegram, undefined);
  });
  it('desde Mi perfil: guardar, cambiar y quitar', async () => {
    let r = await api('POST', { accion: 'telegram', telegram: '@mi_usuario' });
    assert.equal(r.perfil.telegram, '@mi_usuario');
    r = await api('POST', { accion: 'telegram', telegram: 'otro_usuario' });
    assert.equal(r.perfil.telegram, '@otro_usuario');
    r = await api('POST', { accion: 'telegram', telegram: '' });
    assert.equal(r.perfil.telegram, null);
    assert.equal((await accounts.byId(account.id)).telegram, null);
    assert.deepEqual(lines.filter((x) => x.evento === 'perfil_telegram').map((x) => x.accion), ['guardado', 'guardado', 'quitado']);
    assert.deepEqual([(await api('POST', { accion: 'telegram', telegram: 'mal usuario' })).code, (await api('POST', { accion: 'telegram', telegram: ['@x'] })).code], ['bad_telegram', 'bad_telegram']);
  });
  it('sin sesión no; la cuenta demo no; si la base de datos no guarda: 503 y registrado', async () => {
    assert.equal((await api('POST', { accion: 'telegram', telegram: '@mi_usuario' }, { tok: null })).status, 401);
    const demo = createSession({ uid: 'DEMO', demo: true, stats: {} }, ENV.SESSION_SECRET, NOW);
    assert.equal((await api('POST', { accion: 'telegram', telegram: '@mi_usuario' }, { tok: demo })).status, 403);
    const broken = { ...accounts, byId: accounts.byId, update: async () => null };
    const r = await api('POST', { accion: 'telegram', telegram: '@mi_usuario' }, { acc: broken });
    assert.deepEqual([r.status, r.code], [503, 'unavailable']);
    const l = lines.find((x) => x.evento === 'perfil_telegram_fallo');
    assert.equal(l.nivel, 'error');
    assert.doesNotMatch(JSON.stringify(l), /mi_usuario/);
  });
});

describe('Telegram: oculto para los demás, visible para el dueño', () => {
  it('nunca va al Ranking (ni en la base de datos de pruebas ni en la consulta de Supabase)', async () => {
    await accounts.update(account.id, { alias: 'Toro', telegram: '@toro_trader' });
    const rows = await accounts.forRanking();
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((r) => !('telegram' in r)));
    assert.ok(rankingAccounts(rows).every((r) => !('telegram' in r)));
    const src = readFileSync(new URL('../src/cuentas.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src.split('\n').find((l) => l.includes('forRanking: () =>')), /telegram/);
  });
  it('la administración lo ve en la lista de socios (y cuántos lo dieron)', async () => {
    await accounts.update(account.id, { telegram: '@toro_trader' });
    await accounts.insert({ email: 'sin@example.com', pass_hash: 'h', exchange: 'lbank', uid: 'LBA000SIN', verified: true });
    const p = await adminPanel({ accounts, stats: null, store: null, now: NOW });
    assert.equal(p.socios.find((s) => s.uid === 'LBA000SOCIO').telegram, '@toro_trader');
    assert.equal(p.socios.find((s) => s.uid === 'LBA000SIN').telegram, null);
    assert.equal(p.totales.conTelegram, 1);
  });
  it('en Supabase: columna opcional con la misma regla, y la lista del informe/administración la pide', () => {
    const sql = readFileSync(new URL('../supabase/socios.sql', import.meta.url), 'utf8');
    assert.match(sql, /add column if not exists telegram text check \(telegram is null or telegram ~ '\^@\[A-Za-z\]\[A-Za-z0-9_\]\{4,31\}\$'\)/);
    const re = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/;
    for (const v of ['@abcde', '@tu_usuario', 'tu_usuario', '@ñandú12']) assert.equal(re.test(v), cleanTelegram(v) === v, v);
    const src = readFileSync(new URL('../src/cuentas.js', import.meta.url), 'utf8');
    assert.match(src, /REPORT_COLUMNS = '[^']*,telegram,/);
  });
  it('la web limpia igual que el servidor (cleanTelegramWeb en main.js)', () => {
    const main = readFileSync(new URL('../assets/js/main.js', import.meta.url), 'utf8');
    const body = main.slice(main.indexOf('function cleanTelegramWeb'), main.indexOf('const PROFILE_ERRORS'));
    const web = new Function(`${body}; return cleanTelegramWeb;`)();
    for (const v of ['@tu_usuario', ' t.me/tu_usuario ', 'https://telegram.me/Abc_12/', '', '@abcd', '@9x_xxxx', '@ñandú12', '@' + 'a'.repeat(32), '@' + 'a'.repeat(33)]) assert.equal(web(v), cleanTelegram(v), JSON.stringify(v));
  });
});

// El informe diario por email (lo pidió el dueño el 29-12-2026): el Telegram
// junto a cada socio, la lista «Telegram de los socios» con enlace para
// escribirles y la columna en el Excel del cashback.
describe('Telegram en el informe diario', () => {
  const DAY = 86_400_000;
  const AYER = NOW - DAY;
  const iso = (ms) => new Date(ms).toISOString();
  const acc = (id, extra = {}) => ({ id, email: `s${id}@example.com`, exchange: 'lbank', uid: `LBA${id}`, verified: true, created_at: iso(AYER - 9 * DAY), mail_checked_at: iso(AYER), ...extra });
  const accounts = [
    acc('1', { alias: 'Zorro', telegram: '@zorro_fx', mail_stage: 'operar', mail_stage_prev: 'deposito', mail_changed_at: iso(AYER) }),
    acc('2', { alias: 'Aguila', telegram: '@aguila_real', mail_stage: 'inactivo', mail_stage_at: iso(NOW - 3 * DAY) }),
    acc('3', { mail_stage: 'activo', created_at: iso(AYER) }),
    acc('4', { created_at: iso(AYER), telegram: '@recien_llegado' }),
    acc('5', { master: true, telegram: '@el_dueno' }),
    acc('6', { verified: false, telegram: '@sin_confirmar' }),
  ];
  const r = buildReport({ accounts, stats: { 'correos:pasadas': 1, 'vigilancia:pasadas': 1 }, now: NOW });
  const { html, text } = reportEmail(r);

  it('la lista: solo socios confirmados (sin la master), por alias o email, con enlace t.me', () => {
    assert.deepEqual(r.telegram.map((a) => a.telegram), ['@aguila_real', '@recien_llegado', '@zorro_fx']);
    assert.match(html, /Telegram de los socios/);
    assert.match(html, /3 de 4 socios lo han dado\. Solo lo ves tú: no sale en la web\./);
    assert.match(html, /<a href="https:\/\/t\.me\/zorro_fx"[^>]*>@zorro_fx<\/a>/);
    assert.doesNotMatch(html, /el_dueno|sin_confirmar/);
    assert.match(text, /Telegram de los socios: 3 de 4 \(Aguila: @aguila_real, s4@example\.com: @recien_llegado, Zorro: @zorro_fx\)/);
  });
  it('junto a cada socio: cambios de fase, registros e inactivos', () => {
    assert.match(html, /Zorro · s1@example\.com · @zorro_fx · LBANK LBA1/, 'cambio de fase');
    assert.match(html, /Aguila · s2@example\.com · @aguila_real · LBANK LBA2/, 'inactivo');
    assert.match(html, /s4@example\.com · @recien_llegado · LBANK LBA4/, 'registro de ayer');
    assert.match(html, /s3@example\.com · LBANK LBA3/, 'registro de ayer sin Telegram, como siempre');
  });
  it('nadie lo ha dado: lo dice', () => {
    const empty = reportEmail(buildReport({ accounts: [acc('9')], stats: {}, now: NOW }));
    assert.match(empty.html, /0 de 1 socios lo han dado/);
    assert.match(empty.html, /Todavía nadie\./);
    assert.match(empty.text, /Telegram de los socios: 0 de 1$/m);
  });
  it('sin HTML colado: el Telegram y el alias salen escapados', () => {
    const bad = reportEmail(buildReport({ accounts: [acc('7', { alias: '<b>x</b>', telegram: '@ok_user"><script>' })], stats: {}, now: NOW }));
    assert.doesNotMatch(bad.html, /<script>|<b>x<\/b>/);
  });
  it('en las secciones de dinero (pérdidas, ganancias, depósitos) también va el Telegram', () => {
    const w = { id: '1', email: 's1@example.com', alias: 'Zorro', telegram: '@zorro_fx', exchange: 'lbank', uid: 'LBA1' };
    const money = { ok: true, socios: 1, leidos: 1, fallos: 0, sinTiempo: 0, depositos: [{ ...w, amount: 2000, asset: 'USDT', grande: true }], saldos: [{ ...w, antes: 1000, ahora: 2600, cambio: 1600, depositado: 2000 }], total: { ahora: 2600, antes: 1000, ahoraComparable: 2600 } };
    const rr = buildReport({ accounts: [accounts[0]], stats: {}, now: NOW, money });
    const out = reportEmail(rr);
    assert.match(out.html, /💰 Zorro · s1@example\.com · @zorro_fx · LBANK LBA1/);
    assert.match(out.text, /GRANDE Zorro \(@zorro_fx\): 2000 USDT/);
    assert.ok(typeof estimateResults === 'function');
  });
  it('dinero.js lleva el Telegram de cada socio (para esas secciones)', () => {
    const src = readFileSync(new URL('../src/dinero.js', import.meta.url), 'utf8');
    assert.match(src, /telegram: a\.telegram \|\| null/);
  });
  it('Excel del cashback: columna «Telegram» con el enlace (vacía si no lo dio)', () => {
    const list = [
      { id: 'a', email: 'ana@example.com', telegram: '@ana_trader', exchange: 'lbank', uid: 'LBA1', cb_estado: 'pendiente', cb_solicitado_at: '2026-12-28T10:00:00Z' },
      { id: 'b', email: 'bea@example.com', exchange: 'lbank', uid: 'LBA2', cb_estado: 'aprobado', cb_solicitado_at: '2026-12-27T10:00:00Z' },
    ];
    const sheet = unzipSheet(cashbackWorkbook(list), 'xl/worksheets/sheet2.xml');
    assert.ok(sheet.includes('>Telegram<'));
    assert.ok(sheet.includes('https://t.me/ana_trader'));
    const head = sheet.slice(0, sheet.indexOf('</row>'));
    assert.ok(head.indexOf('Email') < head.indexOf('Telegram') && head.indexOf('Telegram') < head.indexOf('UID LBANK'));
    const src = readFileSync(new URL('../src/cuentas.js', import.meta.url), 'utf8');
    assert.match(src, /CASHBACK_COLUMNS = '[^']*telegram/);
  });
});

function unzipSheet(buf, want) {
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extra = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString();
    const start = p + 30 + nameLen + extra;
    if (name === want) return inflateRawSync(buf.subarray(start, start + size)).toString();
    p = start + size;
  }
  return '';
}
