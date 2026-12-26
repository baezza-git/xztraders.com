// Todas las páginas de la web en un navegador de verdad (Chromium), en móvil y
// en escritorio: cargan sin errores de JavaScript, sin desborde lateral y sin
// archivos que falten. Las de socio, con una sesión de socio con depósito.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { DESKTOP, MOBILE, REPO, memberAccount, memberToken, overflow, start } from './ayuda.mjs';

const pages = execFileSync('git', ['ls-files', '*.html'], { cwd: REPO, encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && !f.startsWith('netlify/') && !f.startsWith('test') && !/http-equiv="refresh"/.test(readFileSync(`${REPO}/${f}`, 'utf8')))
  .map((f) => `/${f.replace(/index\.html$/, '')}`)
  .filter((p) => p !== '/socios/admin/'); // la administración tiene su propio test

let s;
let acc;
before(async () => {
  s = await start();
  acc = await memberAccount(s.api);
});
after(async () => s?.close());

for (const [name, device] of [['móvil', MOBILE], ['escritorio', DESKTOP]]) {
  describe(`todas las páginas en ${name}`, () => {
    for (const path of pages) {
      it(path, async () => {
        const member = path.startsWith('/socios/');
        const { page, ctx, errors, failed } = await s.newPage({ device, token: member ? memberToken({ acc: acc.id, uid: acc.uid }) : null });
        await page.goto(s.web + path, { waitUntil: 'load' });
        await page.waitForTimeout(700);
        // Las de socio no te echan a /acceso/ con sesión; las públicas no piden sesión.
        assert.equal(new URL(page.url()).pathname, path, `${path} redirigió a ${page.url()}`);
        assert.deepEqual(errors, [], `errores de JavaScript en ${path}`);
        assert.deepEqual(failed, [], `archivos que faltan en ${path}`);
        assert.equal(await overflow(page), false, `${path} se sale de lado en ${name}`);
        const title = await page.title();
        assert.ok(title.length > 3, `${path} sin título`);
        await ctx.close();
      });
    }
  });
}
