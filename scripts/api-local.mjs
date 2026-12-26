// API local para probar la web en el navegador (docs/PRUEBAS.md).
// Es el mismo handler de producción (src/handler.js) con todo en memoria:
// cuentas, límites y fotos en memoria, LBANK falso y los emails en la consola
// (y el último en <tmp>/xz-ultimo-email.json, con su enlace).
//
//   node scripts/api-local.mjs          → http://localhost:8787
//   python3 -m http.server 8766          → la web en http://localhost:8766
//
// La web llama siempre a https://xztraders-socios.netlify.app: en Playwright,
// redirige esas peticiones a http://localhost:8787 con ctx.route (ver docs).
//
// LBANK falso: ningún UID es socio (la cuenta queda «pendiente»), salvo
// LBA000SOCIO cuando existe el archivo <tmp>/xz-socio.flag (para probar el paso
// de pendiente a socio). Una cuenta cuyo email empieza por «master» es la
// master (administración). La cuenta demo (PACOMASTER) también funciona.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { handleApi } = await import(path.join(repo, 'src/handler.js'));
const { memoryAccounts } = await import(path.join(repo, 'src/cuentas.js'));
const PORT = Number(process.env.PORT || 8787);
const TMP = os.tmpdir();

const accounts = memoryAccounts();
const insert = accounts.insert;
accounts.insert = async (row) => insert({ ...row, ...(row.email.startsWith('master') ? { master: true } : {}) });

const mailer = async (m) => {
  console.log('EMAIL', m.subject, m.text?.match(/https?:\/\/\S+/)?.[0] || '');
  fs.writeFileSync(path.join(TMP, 'xz-ultimo-email.json'), JSON.stringify(m));
};

const ENV = {
  LBANK_API_KEY: 'k',
  LBANK_API_SECRET: 's',
  SESSION_SECRET: 'x'.repeat(40),
  ALLOWED_ORIGINS: 'http://localhost:8765,http://localhost:8766,http://localhost:8767',
  URL_INDICADOR: 'https://example.com/i',
  URL_MENTORIA: 'https://example.com/m',
  SUPABASE_URL: 'mem',
  SUPABASE_SERVICE_KEY: 'mem',
  RESEND_API_KEY: 'mem',
  DEMO_ACCOUNTS: '1',
  SITE_URL: 'http://localhost:8766',
};

const map = new Map();
const store = { get: async (k) => (map.has(k) ? structuredClone(map.get(k)) : null), set: async (k, v) => void map.set(k, structuredClone(v)) };

const fakeLbank = async (url, opts) => {
  const u = new URL(url);
  if (!u.hostname.includes('lbank')) return fetch(url, opts);
  const p = Object.fromEntries(u.searchParams);
  const member = p.openId === 'LBA000SOCIO' && fs.existsSync(path.join(TMP, 'xz-socio.flag'));
  let data = [];
  if (u.pathname.endsWith('/invite/user/info')) data = member ? { openId: p.openId, inviteResult: true, directInvitation: true, createTime: Date.now() - 864e5 * 30, deposit: true, currencyTotalFeeAmt: '0', contractTotalFeeAmt: '0' } : { inviteResult: false };
  else if (u.pathname.endsWith('/money/net/deposit/total')) data = { totalDeposit: '500', totalWithdraw: '0', netDeposit: '500' };
  else if (u.pathname.endsWith('/future/tradePageNew')) data = member ? { hasNext: false, resultList: [{ turnover: 5200, fee: '3.12', feecurrency: 'USDT' }, { turnover: 7300, fee: '4.38', feecurrency: 'USDT' }] } : { hasNext: false, resultList: [] };
  return Response.json({ result: 'true', error_code: 0, data, ts: 1 });
};

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`https://xztraders-socios.netlify.app${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
    try {
      const r = await handleApi(request, ENV, { fetchImpl: fakeLbank, ip: '127.0.0.1', now: Date.now(), store, limitStore: store, photoStore: store, accounts, mailer });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  })
  .listen(PORT, () => console.log(`API local en http://localhost:${PORT}`));
