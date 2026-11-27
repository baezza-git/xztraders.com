// Prueba la conexión con LBANK desde tu ordenador, sin desplegar nada.
// Uso: npm run check-uid -- LBA32323
// Lee las claves de .env (o de las variables de entorno).

import { existsSync, readFileSync } from 'node:fs';
import { lbankGet } from '../src/lbank.js';
import { checkMember, parseUid, readConfig } from '../src/member.js';
import { buildProfile } from '../src/tiers.js';

const env = { ...process.env };
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (match && !(match[1] in process.env)) env[match[1]] = match[2];
  }
}

const id = parseUid(process.argv[2]);
if (!id) {
  console.error('Uso: npm run check-uid -- LBA32323');
  process.exit(1);
}

const config = readConfig(env);
if (!config.apiKey || !config.secretKey) {
  console.error('Faltan LBANK_API_KEY y LBANK_API_SECRET en .env');
  process.exit(1);
}

const options = { apiKey: config.apiKey, secretKey: config.secretKey, baseUrl: config.baseUrl };
try {
  console.log('user/info →', await lbankGet('/affiliate-api/v2/invite/user/info', id, options));
  await new Promise((r) => setTimeout(r, 2500)); // LBANK: 5 peticiones cada 10 s
  const result = await checkMember(id, config);
  if (!result.ok) {
    console.log('Resultado →', result);
  } else {
    const { monthDays, ...stats } = result.stats;
    console.log('Volumen →', stats);
    const p = buildProfile({ uid: process.argv[2], stats: result.stats }, env);
    console.log(`Nivel de socio → ${p.tier.name}${p.next ? ` (faltan ${p.next.left} USDT para ${p.next.name})` : ''}`);
    console.log(`Objetivos del mes → ${p.goals.items.filter((g) => g.reached).map((g) => g.name).join(', ') || 'ninguno'}`);
  }
} catch (err) {
  console.error(`Error: ${err.message} (code=${err.code ?? '-'}, status=${err.status ?? '-'})`);
  process.exit(1);
}
