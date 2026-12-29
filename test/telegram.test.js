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
