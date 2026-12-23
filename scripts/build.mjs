// Versiones comprimidas de la web (las que cargan las páginas):
//   assets/js/main.js      → assets/js/main.min.js
//   assets/css/styles.css  → assets/css/styles.min.css
// Sin comentarios ni espacios: menos que descargar y que leer en el móvil.
// Cada .min lleva arriba el sha256 de su original; test/build.test.js falla
// si alguien cambia el original y no vuelve a ejecutar `npm run build`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const ESBUILD = 'esbuild@0.25.12';
export const FILES = [
  ['assets/js/main.js', 'assets/js/main.min.js'],
  ['assets/css/styles.css', 'assets/css/styles.min.css'],
];
export const sha = (text) => createHash('sha256').update(text).digest('hex');
export const banner = (src, name = src) => `/* xz-build ${sha(readFileSync(src, 'utf8'))} · generado con npm run build desde ${name} */`;

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [src, out] of FILES) {
    const min = execFileSync('npx', ['-y', ESBUILD, src, '--minify', '--legal-comments=none', '--log-level=warning'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    writeFileSync(out, `${banner(src)}\n${min}`);
    const a = readFileSync(src).length;
    const b = readFileSync(out).length;
    console.log(`${out}: ${Math.round(a / 1024)} KB → ${Math.round(b / 1024)} KB`);
  }
}
