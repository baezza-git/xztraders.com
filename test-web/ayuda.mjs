// Ayudas de los tests de navegador (test-web/*.test.mjs): levanta la web
// (servidor estático del repo) y la API local (scripts/api-local.mjs) en
// puertos libres, abre Chromium con Playwright y redirige a la API local las
// llamadas que la web hace a https://xztraders-socios.netlify.app.
//
// Playwright: en local, el instalado en el sistema (NODE_PATH=$(npm root -g));
// en GitHub Actions se instala en el workflow (.github/workflows/pruebas.yml).
import http from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SESSION_SECRET, createLocalApi } from '../scripts/api-local.mjs';
import { createSession } from '../src/session.js';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    throw new Error('Falta Playwright. En local: NODE_PATH=$(npm root -g) npm run test:web. En otra máquina: npm install --no-save playwright@1.63.0 && npx playwright install chromium');
  }
}
export const { chromium, devices } = loadPlaywright();

const REAL_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const MOBILE = { ...devices['iPhone 13'], deviceScaleFactor: 1 };
export const DESKTOP = { viewport: { width: 1280, height: 900 } };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.txt': 'text/plain' };

function staticServer() {
  return http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(REPO, p);
    if (!file.startsWith(REPO) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404);
      return res.end('404');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
}
const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));

/* Arranca todo. Devuelve { web, api, browser, newPage, close }. */
export async function start() {
  const webServer = staticServer();
  const webPort = await listen(webServer);
  const web = `http://127.0.0.1:${webPort}`;
  const api = createLocalApi({ siteUrl: web, origins: [web], quiet: true });
  const apiPort = await listen(api.server);
  const browser = await chromium.launch();

  /* Página nueva con la API local. opts: device (MOBILE/DESKTOP), token
     (sesión en localStorage), routes ([[regex, handler]] que ganan a la API
     local), webdriver (false para que la web mande visitas y errores). */
  async function newPage({ device = MOBILE, token = null, routes = [], webdriver = true, bypassCSP = false } = {}) {
    // Simulando a una persona (webdriver: false): sin «HeadlessChrome» en el
    // navegador, que el servidor trata como robot y no cuenta.
    const userAgent = !webdriver && !device.userAgent ? REAL_CHROME : device.userAgent;
    const ctx = await browser.newContext({ ...device, ...(userAgent ? { userAgent } : {}), bypassCSP });
    const page = await ctx.newPage();
    const errors = [];
    const failed = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    page.on('response', (r) => r.status() >= 400 && r.url().startsWith(web) && failed.push(`${r.status()} ${r.url()}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|xztraders-socios\.netlify\.app)/, (r) => r.abort());
    // Nada de internet: tampoco los WebSocket (Binance en directo). Se abren
    // pero no llega nada, como un mercado parado.
    await ctx.routeWebSocket(/^wss?:\/\//, () => {});
    await ctx.route(/xztraders-socios\.netlify\.app\/api\//, async (r) => {
      const u = new URL(r.request().url());
      try {
        await r.fulfill({ response: await r.fetch({ url: `http://127.0.0.1:${apiPort}${u.pathname}${u.search}` }) });
      } catch {
        await r.abort().catch(() => {});
      }
    });
    // Las rutas propias, después: en Playwright gana la última registrada.
    for (const [re, fn] of routes) await ctx.route(re, fn);
    await ctx.addInitScript(
      ({ t, wd }) => {
        if (window.top !== window) return; // los iframes (vídeos, gráficos) no
        if (t) localStorage.setItem('xz_socio', t);
        if (!wd) Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      },
      { t: token, wd: webdriver },
    );
    return { page, ctx, errors, failed };
  }

  return {
    web,
    api,
    apiPort,
    browser,
    newPage,
    async close() {
      await browser.close();
      webServer.close();
      api.server.close();
    },
  };
}

/* Cuenta de socio verificada en la API local (para las páginas que la leen:
   perfil, cashback…). Devuelve la fila (con su id). */
let seq = 0;
// Con alias por defecto (si no, sale el popup «Elige tu alias» y tapa la
// página); `alias: null` para una cuenta sin alias (test-web/alias-popup).
export async function memberAccount(api, { email = `socio${++seq}x${Date.now().toString(36)}@example.com`, uid = `LBA9${String(seq).padStart(6, '0')}`, exchange = 'lbank', password = 'Clave-larga-123', master = false, alias = `Socio${seq}${Date.now().toString(36).slice(-6)}` } = {}) {
  const { hashPassword } = await import('../src/cuentas.js');
  const row = await api.accounts.insert({ email: master ? `master-${email}` : email, exchange, uid, pass_hash: await hashPassword(password), ...(alias ? { alias } : {}) });
  // Un UID solo puede estar en una cuenta verificada: cada cuenta de prueba, el suyo.
  if (!(await api.accounts.update(row.id, { verified: true, verified_at: new Date().toISOString() }))) throw new Error(`UID ${uid} ya usado en otra cuenta de prueba`);
  return { ...row, password, email: master ? `master-${email}` : email };
}

/* Sesión de socio sin pasar por el login (para las páginas de socio). */
export function memberToken({ exchange = 'lbank', deposited = true, lifetime = 25000, acc = 'acc-test', uid = 'LBA000TXT', extra = {} } = {}) {
  const now = Date.now();
  const stats = { exchange, since: now - 90 * 864e5, deposit: { ok: deposited, amount: deposited ? 150 : 0 }, deposited, lifetime, month: 3000, previousMonth: 5000, week: 800, monthDays: [], complete: true, tierId: 'none', lastTrade: deposited ? now - 2 * 864e5 : null, ...extra };
  return createSession({ uid, at: now, stats, acc }, SESSION_SECRET, now, 12);
}

/* ¿La página se sale de lado? (desborde horizontal) */
export const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
