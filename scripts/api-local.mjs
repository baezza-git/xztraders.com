// API local para probar la web en el navegador (docs/PRUEBAS.md).
// Es el mismo handler de producción (src/handler.js) con todo en memoria:
// cuentas, límites y fotos en memoria, LBANK falso y los emails guardados
// (en la consola y en <tmp>/xz-ultimo-email.json, con su enlace).
//
//   node scripts/api-local.mjs          → http://localhost:8787
//   python3 -m http.server 8766          → la web en http://localhost:8766
//
// La web llama siempre a https://xztraders-socios.netlify.app: en Playwright,
// redirige esas peticiones a la API local con ctx.route (ver docs/PRUEBAS.md).
// Los tests de navegador (test-web/) usan createLocalApi() directamente.
//
// LBANK falso: ningún UID es socio (la cuenta queda «pendiente»), salvo los de
// `members` (y LBA000SOCIO cuando existe <tmp>/xz-socio.flag). Una cuenta cuyo
// email empieza por «master» es la master (administración). La cuenta demo
// (PACOMASTER) también funciona.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from '../src/handler.js';
import { memoryAccounts } from '../src/cuentas.js';
import { memoryStats } from '../src/estadisticas.js';

export const SESSION_SECRET = 'x'.repeat(40);
const TMP = os.tmpdir();

export function createLocalApi({ siteUrl = 'http://localhost:8766', origins = [], members = new Set(), saveLastMail = false, quiet = false } = {}) {
  const accounts = memoryAccounts();
  const insert = accounts.insert;
  accounts.insert = async (row) => insert({ ...row, ...(row.email.startsWith('master') ? { master: true } : {}) });
  const mails = [];
  const mailer = async (m) => {
    mails.push(m);
    if (!quiet) console.log('EMAIL', m.subject, m.text?.match(/https?:\/\/\S+/)?.[0] || '');
    if (saveLastMail) fs.writeFileSync(path.join(TMP, 'xz-ultimo-email.json'), JSON.stringify(m));
  };
  const env = {
    LBANK_API_KEY: 'k',
    LBANK_API_SECRET: 's',
    SESSION_SECRET,
    ALLOWED_ORIGINS: ['http://localhost:8765', 'http://localhost:8766', 'http://localhost:8767', ...origins].join(','),
    URL_INDICADOR: 'https://example.com/i',
    URL_MENTORIA: 'https://example.com/m',
    SUPABASE_URL: 'mem',
    SUPABASE_SERVICE_KEY: 'mem',
    RESEND_API_KEY: 'mem',
    DEMO_ACCOUNTS: '1',
    SITE_URL: siteUrl,
  };
  const map = new Map();
  const store = { get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : null), set: async (k, v) => void map.set(k, structuredClone(v)) };
  const stats = memoryStats();
  const isMember = (uid) => members.has(uid) || (uid === 'LBA000SOCIO' && fs.existsSync(path.join(TMP, 'xz-socio.flag')));

  const fakeLbank = async (url, opts) => {
    const u = new URL(url);
    // YouTube (GET /api/directo): sin salir a internet, siempre «no en directo».
    if (u.hostname === 'www.youtube.com') {
      const data = { contents: [{ lockupViewModel: { contentId: 'xzLocal0001', badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT' } }] };
      return new Response(`<script>var ytInitialData = ${JSON.stringify(data)};</script>`, { headers: { 'Content-Type': 'text/html' } });
    }
    if (!u.hostname.includes('lbank')) return fetch(url, opts);
    const p = Object.fromEntries(u.searchParams);
    const member = isMember(p.openId);
    let data = [];
    if (u.pathname.endsWith('/invite/user/info')) data = member ? { openId: p.openId, inviteResult: true, directInvitation: true, createTime: Date.now() - 864e5 * 30, deposit: true, currencyTotalFeeAmt: '0', contractTotalFeeAmt: '0' } : { inviteResult: false };
    else if (u.pathname.endsWith('/money/net/deposit/total')) data = { totalDeposit: '500', totalWithdraw: '0', netDeposit: '500' };
    else if (u.pathname.endsWith('/future/tradePageNew')) data = member ? { hasNext: false, resultList: [{ turnover: 5200, fee: '3.12', feecurrency: 'USDT' }, { turnover: 7300, fee: '4.38', feecurrency: 'USDT' }] } : { hasNext: false, resultList: [] };
    return Response.json({ result: 'true', error_code: 0, data, ts: 1 });
  };

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`https://xztraders-socios.netlify.app${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
    try {
      const r = await handleApi(request, env, { fetchImpl: fakeLbank, ip: '127.0.0.1', now: Date.now(), store, limitStore: store, photoStore: store, accounts, mailer, stats });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });
  return { server, accounts, mails, members, stats, env, store };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8787);
  createLocalApi({ saveLastMail: true }).server.listen(port, () => console.log(`API local en http://localhost:${port}`));
}
