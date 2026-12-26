// Seguridad: la administración solo con su sesión, CORS solo desde la web,
// cabeceras de seguridad en todas las respuestas, ninguna clave en el
// repositorio y todas las páginas con su CSP (sin scripts en línea libres).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { handleApi, resetState } from '../src/handler.js';
import { createSession } from '../src/session.js';

const ENV = { LBANK_API_KEY: 'k', LBANK_API_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://xztraders.com' };
const NOW = Date.UTC(2026, 11, 26, 11);
const MEMBER = createSession({ uid: 'LBA1234567', acc: 'acc-1' }, ENV.SESSION_SECRET, NOW, 8);
// Firmado con el secreto de socio (no el de administración): no vale como admin.
const FAKE_ADMIN = createSession({ adm: 1, acc: 'acc-1' }, ENV.SESSION_SECRET, NOW, 8);
const ADMIN_ROUTES = ['/api/admin/cashback', '/api/admin/uid?uid=LBA1', '/api/admin/estadisticas', '/api/admin/exchange', '/api/admin/kickback', '/api/admin/revenue'];
// Cualquier llamada a fuera (LBANK, Supabase…) en estas pruebas es un fallo.
const noFetch = async (url) => {
  throw new Error(`no debería llamar a ${url}`);
};
const call = (path, { method = 'GET', headers = {}, body } = {}) => handleApi(new Request(`https://xztraders-socios.netlify.app${path}`, { method, headers, body }), ENV, { now: NOW, fetchImpl: noFetch });

beforeEach(() => resetState());

describe('administración', () => {
  for (const path of ADMIN_ROUTES) {
    it(`${path.split('?')[0]}: 401 sin sesión, con la de un socio o con una firmada con otro secreto`, async () => {
      for (const token of [null, MEMBER, FAKE_ADMIN, 'basura.basura']) {
        const r = await call(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        assert.equal(r.status, 401, `${path} con ${token ? token.slice(0, 8) : 'nada'}`);
        const body = await r.json();
        assert.equal(body.ok, false);
      }
    });
  }

  it('el acceso de administración con contraseña equivocada: 401 y se limita', async () => {
    const env = { ...ENV, ADMIN_PASSWORD: 'una-clave-larga-de-verdad' };
    let last;
    for (let i = 0; i < 12; i++) {
      last = await handleApi(new Request('https://xztraders-socios.netlify.app/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: `mala-${i}` }) }), env, { now: NOW, fetchImpl: noFetch, ip: '203.0.113.9' });
    }
    assert.ok([401, 429, 503].includes(last.status), `estado ${last.status}`);
  });
});

describe('CORS y orígenes', () => {
  it('desde otra web: 403 y sin cabeceras CORS', async () => {
    const r = await call('/api/me', { headers: { Origin: 'https://malo.example' } });
    assert.equal(r.status, 403);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
  });

  it('desde la web: permitido, con su origen exacto (nunca «*»)', async () => {
    const r = await call('/api/me', { headers: { Origin: 'https://xztraders.com' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://xztraders.com');
  });

  it('métodos que no tocan: 405; rutas que no existen: 404', async () => {
    assert.equal((await call('/api/me', { method: 'DELETE' })).status, 405);
    assert.equal((await call('/api/admin/login')).status, 405);
    assert.equal((await call('/api/../../etc/passwd')).status, 404);
    assert.equal((await call('/api/nada')).status, 404);
  });
});

describe('cabeceras de seguridad en todas las respuestas', () => {
  const cases = [
    ['/api/me', {}],
    ['/api/nada', {}],
    ['/api/me', { method: 'OPTIONS', headers: { Origin: 'https://xztraders.com' } }],
    ['/api/visita', { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0' }, body: '{"p":"/"}' }],
    ['/api/error', { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0' }, body: '{}' }],
  ];
  for (const [path, opts] of cases) {
    it(`${opts.method || 'GET'} ${path}`, async () => {
      const r = await call(path, opts);
      assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
      assert.equal(r.headers.get('Cache-Control'), 'no-store');
      assert.match(r.headers.get('Strict-Transport-Security') || '', /max-age=31536000/);
    });
  }

  it('los errores nunca devuelven detalles internos', async () => {
    const r = await handleApi(new Request('https://x.test/api/me'), ENV, { now: NOW, accounts: { get: () => { throw new Error('SECRETO interno'); } } });
    assert.doesNotMatch(await r.text(), /SECRETO|stack|at /);
  });

  it('un cuerpo enorme ni se lee', async () => {
    const r = await call('/api/visita', { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0', 'Content-Length': '5000000' }, body: 'x'.repeat(10) });
    assert.equal(r.status, 204);
  });
});

describe('repositorio', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((f) => f && !/\.(png|jpe?g|webp|ico|woff2?|xlsx|min\.(js|css))$/.test(f) && !f.startsWith('test/fixtures/'));

  it('ninguna clave ni token en el código', () => {
    const SECRET = /\b(re_[A-Za-z0-9]{20,}|sk_(live|test)_[A-Za-z0-9]{10,}|eyJhbGciOi[\w-]{10,}\.[\w-]{20,}\.[\w-]{10,}|sb_secret_[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16})/;
    const hits = files.filter((f) => SECRET.test(readFileSync(f, 'utf8')));
    assert.deepEqual(hits, []);
  });

  it('ningún email personal en el código (solo los de xztraders.com y los de ejemplo)', () => {
    const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
    const OK = /@(xztraders\.com|example\.(com|org)|x\.(com|test)|test\.com|demo\.com|anthropic\.com|users\.noreply\.github\.com)$|^(ana|yo|socio|a|b|test|user|nuevo|otro|nombre|tu|email)[@.]/i;
    const hits = [];
    for (const f of files.filter((f) => /^(src|netlify|assets\/js|scripts)\//.test(f))) {
      for (const m of readFileSync(f, 'utf8').match(EMAIL) || []) if (!OK.test(m)) hits.push(`${f}: ${m}`);
    }
    assert.deepEqual(hits, []);
  });

  it('GitHub Pages no publica el código, la documentación ni la base de datos', () => {
    const exclude = readFileSync('_config.yml', 'utf8');
    for (const p of ['src', 'netlify', 'scripts', 'test', 'test-web', 'docs', 'supabase', 'CLAUDE.md', 'README.md', '.github', 'package.json']) assert.match(exclude, new RegExp(`^\\s*- ${p.replace('.', '\\.')}\\s*$`, 'm'), p);
  });

  it('.env y claves fuera de git', () => {
    assert.deepEqual(files.filter((f) => !f.endsWith('.example') && /(^|\/)\.env(\.|$)|\.pem$|\.key$|credentials/i.test(f)), []);
  });
});

describe('páginas de la web', () => {
  const pages = execFileSync('git', ['ls-files', '*.html'], { encoding: 'utf8' }).split('\n').filter((f) => f && !f.startsWith('netlify/') && !f.startsWith('test/'));

  it('todas con CSP, sin unsafe-inline ni unsafe-eval en los scripts', () => {
    const bad = [];
    for (const f of pages) {
      const html = readFileSync(f, 'utf8');
      const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
      if (!csp) bad.push(`${f}: sin CSP`);
      else {
        if (/script-src[^;]*'unsafe-(inline|eval)'/.test(csp)) bad.push(`${f}: unsafe en script-src`);
        if (!/object-src 'none'/.test(csp) || !/base-uri 'none'/.test(csp)) bad.push(`${f}: falta object-src/base-uri`);
      }
    }
    assert.deepEqual(bad, []);
  });

  it('los enlaces que abren otra pestaña llevan rel="noopener"', () => {
    const bad = [];
    for (const f of pages) for (const a of readFileSync(f, 'utf8').match(/<a\b[^>]*target="_blank"[^>]*>/g) || []) if (!/rel="[^"]*noopener/.test(a)) bad.push(`${f}: ${a.slice(0, 80)}`);
    assert.deepEqual(bad, []);
  });

  it('el JavaScript de la web no usa innerHTML, eval ni document.write', () => {
    for (const f of ['assets/js/main.js', 'assets/js/admin.js', 'assets/js/member-guard.js', 'assets/js/session-redirect.js']) {
      assert.doesNotMatch(readFileSync(f, 'utf8'), /\.innerHTML\s*=|insertAdjacentHTML|document\.write\(|\beval\(|new Function\(/, f);
    }
  });
});
