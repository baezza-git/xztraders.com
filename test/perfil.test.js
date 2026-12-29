import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';
import { checkPassword, hashPassword, memoryAccounts } from '../src/cuentas.js';
import { PHOTO_MAX_BYTES, cleanAlias, parsePhoto } from '../src/perfil.js';

// Perfil del socio (src/perfil.js): alias, foto y contraseña.
const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_KEY: 'service', RESEND_API_KEY: 're_test' };
const NOW = Date.UTC(2026, 11, 24, 10);
const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64')}`;

let accounts, photos, mails, account, token;
const memStore = () => {
  const m = new Map();
  return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v) };
};
const api = (method, body, tok = token) =>
  handleApi(
    new Request('https://xztraders-socios.netlify.app/api/perfil', { method, headers: { 'Content-Type': 'application/json', Origin: 'https://xztraders.com', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    ENV,
    { now: NOW, accounts, photoStore: photos, mailer: async (m) => mails.push(m), ip: '7.7.7.7' }
  ).then(async (r) => ({ status: r.status, ...(await r.json()) }));

describe('perfil del socio', () => {
  beforeEach(async () => {
    resetState();
    accounts = memoryAccounts();
    photos = memStore();
    mails = [];
    account = await accounts.insert({ email: 'socio@example.com', pass_hash: await hashPassword('clave-vieja-1'), exchange: 'lbank', uid: 'LBA000SOCIO', verified: true });
    token = createSession({ uid: 'LBA000SOCIO', acc: account.id, stats: {} }, ENV.SESSION_SECRET, NOW);
  });

  it('alias: limpio, de 2 a 20 y sin símbolos raros', () => {
    assert.equal(cleanAlias('  Paco   Trader '), 'Paco Trader');
    assert.equal(cleanAlias('Ñandú_99'), 'Ñandú_99');
    assert.equal(cleanAlias(''), null);
    assert.equal(cleanAlias(null), null);
    assert.equal(cleanAlias('a'), undefined);
    assert.equal(cleanAlias('x'.repeat(21)), undefined);
    assert.equal(cleanAlias('<script>'), undefined);
    assert.equal(cleanAlias('hola@mail.com'), undefined);
    assert.equal(cleanAlias(42), undefined);
  });

  it('foto: solo JPEG, PNG o WebP de verdad y pequeña', () => {
    assert.equal(parsePhoto(JPEG).type, 'image/jpeg');
    assert.equal(parsePhoto('data:image/svg+xml;base64,PHN2Zz4=').error, 'photo_type');
    // Dice ser PNG pero es un JPEG.
    assert.equal(parsePhoto(JPEG.replace('image/jpeg', 'image/png')).error, 'photo_type');
    const big = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(PHOTO_MAX_BYTES)]).toString('base64')}`;
    assert.equal(parsePhoto(big).error, 'photo_big');
  });

  it('sin sesión de cuenta no hay perfil; la demo no cambia nada', async () => {
    assert.equal((await api('GET', null, null)).code, 'no_session');
    const demo = createSession({ uid: 'PACOMASTER', demo: true, stats: {} }, ENV.SESSION_SECRET, NOW);
    assert.equal((await api('POST', { accion: 'alias', alias: 'Demo' }, demo)).code, 'demo');
  });

  it('el alias no se repite entre socios (sin distinguir mayúsculas): alias_taken', async () => {
    const other = await accounts.insert({ email: 'otro@example.com', exchange: 'lbank', uid: 'LBA000OTRO', verified: true, alias: 'Carlos' });
    for (const alias of ['Carlos', 'carlos', 'CARLOS', '  carlos ']) {
      const r = await api('POST', { accion: 'alias', alias });
      assert.deepEqual([r.status, r.ok, r.code], [409, false, 'alias_taken'], alias);
    }
    assert.equal((await accounts.byId(account.id)).alias ?? null, null, 'no se guarda');
    assert.equal((await accounts.byId(other.id)).alias, 'Carlos', 'el otro sigue con el suyo');
    // Otro distinto sí; volver a guardar el suyo propio (o cambiar mayúsculas) también.
    assert.equal((await api('POST', { accion: 'alias', alias: 'Carlos2' })).perfil.alias, 'Carlos2');
    assert.equal((await api('POST', { accion: 'alias', alias: 'carlos2' })).perfil.alias, 'carlos2');
    // Quitarlo siempre se puede, y entonces otro lo puede usar.
    assert.equal((await api('POST', { accion: 'alias', alias: '' })).perfil.alias, null);
    const otherTok = createSession({ uid: 'LBA000OTRO', acc: other.id, stats: {} }, ENV.SESSION_SECRET, NOW);
    assert.equal((await api('POST', { accion: 'alias', alias: 'carlos2' }, otherTok)).perfil.alias, 'carlos2');
    assert.equal((await api('POST', { accion: 'alias', alias: 'Carlos2' })).code, 'alias_taken');
  });

  it('en Supabase, un índice único sobre lower(alias) (y el 409 se convierte en alias_taken)', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../supabase/socios.sql', import.meta.url), 'utf8');
    assert.match(sql, /create unique index if not exists socios_alias_unico on public\.socios \(lower\(alias\)\) where alias is not null;/);
    const { supabaseAccounts } = await import('../src/cuentas.js');
    const db = supabaseAccounts(ENV, async () => new Response('{"code":"23505"}', { status: 409 }));
    assert.equal(await db.update(account.id, { alias: 'Carlos' }), null);
  });

  it('el rango de trader va con el perfil (por el volumen acumulado de la sesión)', async () => {
    assert.equal((await api('GET')).rango, null, 'sin volumen: sin rango');
    const rich = createSession({ uid: 'LBA000SOCIO', acc: account.id, stats: { lifetime: 1_650_000 } }, ENV.SESSION_SECRET, NOW);
    assert.deepEqual((await api('GET', null, rich)).rango, { nivel: 'plata', nombre: 'Plata III', siguiente: { nombre: 'Plata II', faltan: 250_000 } });
    assert.equal((await api('POST', { accion: 'alias', alias: 'Rico' }, rich)).rango.nombre, 'Plata III', 'también al guardar');
  });

  it('ver el perfil, cambiar el alias y la foto', async () => {
    const r = await api('GET');
    assert.deepEqual(r.perfil, { alias: null, telegram: null, email: 'socio@example.com', exchange: 'lbank', uid: 'LBA000SOCIO', desde: account.created_at, foto: null });
    assert.equal((await api('POST', { accion: 'alias', alias: 'Paco' })).perfil.alias, 'Paco');
    assert.equal((await accounts.byId(account.id)).alias, 'Paco');
    assert.equal((await api('POST', { accion: 'alias', alias: '<b>' })).code, 'bad_alias');
    const up = await api('POST', { accion: 'foto', foto: JPEG });
    assert.equal(up.perfil.foto, JPEG);
    assert.equal((await api('GET')).perfil.foto, JPEG);
    assert.ok((await accounts.byId(account.id)).foto_at);
    assert.equal((await api('POST', { accion: 'foto', foto: 'data:text/html;base64,PGgxPg==' })).code, 'photo_type');
    assert.equal((await api('POST', { accion: 'foto', foto: null })).perfil.foto, null);
    assert.equal((await api('GET')).perfil.foto, null);
  });

  it('cambiar la contraseña: con la actual, y avisa por email', async () => {
    assert.equal((await api('POST', { accion: 'clave', actual: 'mala', nueva: 'clave-nueva-2' })).code, 'bad_password');
    assert.equal((await api('POST', { accion: 'clave', actual: 'clave-vieja-1', nueva: 'corta' })).code, 'password_short');
    assert.equal((await api('POST', { accion: 'clave', actual: 'clave-vieja-1', nueva: 'clave-vieja-1' })).code, 'same_password');
    assert.equal((await api('POST', { accion: 'clave', actual: 'clave-vieja-1', nueva: 'clave-nueva-2' })).ok, true);
    const saved = await accounts.byId(account.id);
    assert.equal(await checkPassword('clave-nueva-2', saved.pass_hash), true);
    assert.equal(await checkPassword('clave-vieja-1', saved.pass_hash), false);
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, 'socio@example.com');
    assert.match(mails[0].subject, /contraseña ha cambiado/);
    // La respuesta nunca trae el hash.
    assert.ok(!JSON.stringify(await api('GET')).includes('scrypt'));
  });
});
