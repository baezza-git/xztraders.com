// Herramientas de scripts/: check-uid.mjs (probar un UID con LBANK desde el
// ordenador). Sin UID o sin claves dice qué falta y termina con error, sin
// llamar a LBANK.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const SCRIPT = new URL('../scripts/check-uid.mjs', import.meta.url).pathname;
// En una carpeta vacía (sin .env) y sin las claves de LBANK.
const run = (args) => {
  const env = { ...process.env };
  delete env.LBANK_API_KEY;
  delete env.LBANK_API_SECRET;
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: mkdtempSync(join(tmpdir(), 'xz-check-')), env, encoding: 'utf8', timeout: 20_000 });
};

describe('scripts/check-uid.mjs', () => {
  it('sin UID (o con uno no válido): explica el uso y sale con error', () => {
    for (const args of [[], ['no vale!']]) {
      const r = run(args);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /Uso: npm run check-uid -- LBA32323/);
    }
  });
  it('sin las claves de LBANK: dice cuáles faltan y no llama a nadie', () => {
    const r = run(['LBA32323']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Faltan LBANK_API_KEY y LBANK_API_SECRET/);
    assert.doesNotMatch(r.stdout, /user\/info/);
  });
});
