// Las páginas cargan main.min.js y styles.min.css (scripts/build.mjs). Si se
// cambia el original y no se ejecuta `npm run build`, estos tests fallan.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { FILES, banner } from '../scripts/build.mjs';

const root = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(join(root, f), 'utf8');

describe('versiones comprimidas (npm run build)', () => {
  for (const [src, out] of FILES) {
    it(`${out} está al día con ${src}`, () => {
      const first = read(out).split('\n', 1)[0];
      assert.equal(first, banner(join(root, src), src), `${out} está viejo: ejecuta npm run build`);
    });
  }

  it('la PRERENDER_RULES comprimida es idéntica a la original (misma huella en la CSP)', () => {
    const a = read('assets/js/main.js').match(/const PRERENDER_RULES = '([^']+)';/)[1];
    const b = read('assets/js/main.min.js').match(/PRERENDER_RULES='([^']+)'/)[1];
    assert.equal(b, a);
  });

  it('ninguna página carga main.js o styles.css sin comprimir', () => {
    const pages = [];
    const walk = (dir) => {
      for (const name of readdirSync(join(root, dir))) {
        if (['node_modules', '.git', 'netlify'].includes(name)) continue;
        const rel = join(dir, name);
        if (statSync(join(root, rel)).isDirectory()) walk(rel);
        else if (name.endsWith('.html')) pages.push(rel);
      }
    };
    walk('.');
    for (const page of pages) {
      const html = read(page);
      assert.ok(!/(src|href)="[^"]*assets\/js\/main\.js/.test(html), `${page} carga main.js`);
      assert.ok(!/(src|href)="[^"]*assets\/css\/styles\.css/.test(html), `${page} carga styles.css`);
    }
  });
});
