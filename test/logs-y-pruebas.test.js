// Regla del dueño (29-12-2026): «cada función, cada servicio, cada js, todo
// tiene que tener logs y tests, y que se registre todo bien para saber si hay
// fallos». Esta prueba lo vigila en todo el proyecto, también en lo que se
// añada después:
//   1. Ningún fallo se traga en silencio: cada `catch` (y `.catch(...)`) del
//      servidor y de la web registra el fallo —log() en el servidor, logWeb()
//      en la web, logAdm() en la administración—, lo relanza (throw), o explica
//      con un comentario «sin log: motivo» por qué no hace falta. La única
//      excepción: leer el cuerpo de una respuesta (`.json().catch`,
//      `.text().catch`), porque el fallo se ve en el código HTTP.
//   2. Cada suceso que se registra está explicado en docs/OPERACIONES.md.
//   3. Cada archivo de código tiene pruebas que lo nombran.
//   4. Sin console.* en src/ (solo log.js) y niveles válidos.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { findCatches } from './helpers/catches.js';

const ROOT = new URL('../', import.meta.url).pathname;
const read = (f) => readFileSync(ROOT + f, 'utf8');
const list = (dir, re) => readdirSync(ROOT + dir).filter((f) => re.test(f)).map((f) => `${dir}/${f}`);

const SERVER = [...list('src', /\.js$/), ...list('netlify/functions', /\.mjs$/)];
const WEB = list('assets/js', /^(?!.*\.min\.js$).*\.js$/);
const CODE = [...SERVER, ...WEB, ...list('scripts', /\.m?js$/)];

const OK = /\blog(?:Web|Adm)?\(|\bthrow\b|sin log:/;
const BODY_PARSE = /\.(?:json|text)\(\)\s*$/;

// Los catch que no registran ni explican por qué.
export function silentCatches(src) {
  return findCatches(src).filter((c) => {
    if (OK.test(c.body)) return false;
    if (c.kind === '.catch') {
      const before = src.slice(0, src.split('\n').slice(0, c.line - 1).join('\n').length + 1 + src.split('\n')[c.line - 1].indexOf('.catch'));
      if (BODY_PARSE.test(before)) return false;
    }
    return true;
  });
}

describe('logs: el buscador de catch (test/helpers/catches.js)', () => {
  it('encuentra los catch callados y acepta los que registran, relanzan o explican', () => {
    const src = [
      'try { a(); } catch {}', // 1: callado
      'try { a(); } catch (err) { log("aviso", "x", { error: err.message }); }',
      'try { a(); } catch (err) { throw err; }',
      'try { a(); } catch { /* sin log: almacenamiento del navegador */ }',
      'p.catch(() => null);', // 5: callado
      'p.catch((err) => logWeb("donde", err));',
      'const b = await res.json().catch(() => null);', // leer la respuesta: vale
      "const s = 'catch {}'; // un texto, no código",
      'try { a(); } catch (e) {\n  const x = `${"}"}`;\n}', // 9 y 10: callado, con plantilla
    ].join('\n');
    assert.deepEqual(silentCatches(src).map((c) => c.line), [1, 5, 9]);
  });
  it('no se confunde con llaves dentro de textos, plantillas y expresiones regulares', () => {
    const src = "try { const r = /[{}]/g; const t = `a ${'{'} b`; } catch { log('aviso', 'x'); }\ntry {} catch { const s = '}'; }";
    const found = findCatches(src);
    assert.equal(found.length, 2);
    assert.match(found[0].body, /log\('aviso'/);
    assert.equal(silentCatches(src).length, 1);
  });
});

describe('logs: ningún fallo se traga en silencio', () => {
  for (const f of [...SERVER, ...WEB]) {
    it(f, () => {
      const bad = silentCatches(read(f)).map((c) => `línea ${c.line}: ${c.body.replace(/\s+/g, ' ').slice(0, 80)}`);
      assert.deepEqual(bad, [], `Cada catch tiene que registrar el fallo (log / logWeb / logAdm), relanzarlo o decir «sin log: motivo»:\n${bad.join('\n')}`);
    });
  }
  it('cada «sin log:» dice el motivo (tres palabras o más)', () => {
    const bad = [];
    for (const f of [...SERVER, ...WEB]) {
      for (const [i, line] of read(f).split('\n').entries()) {
        const m = line.match(/sin log:\s*([^*]*)/);
        if (m && m[1].trim().split(/\s+/).filter(Boolean).length < 3) bad.push(`${f}:${i + 1}`);
      }
    }
    assert.deepEqual(bad, []);
  });
});

// Sucesos del registro: log('nivel', 'evento', …) con el evento escrito tal cual.
function loggedEvents(src) {
  const out = [];
  const re = /\blog\(/g;
  let m;
  while ((m = re.exec(src))) {
    const before = src.slice(Math.max(0, m.index - 20), m.index);
    if (/function\s+$|\.\s*$/.test(before)) continue;
    const args = src.slice(m.index, m.index + 240);
    const names = [...args.matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]).filter((x) => !['info', 'aviso', 'error'].includes(x));
    if (names.length) out.push(names[0]);
  }
  return out;
}

describe('logs: cada suceso está explicado y bien escrito', () => {
  const docs = read('docs/OPERACIONES.md');
  it('cada evento que se registra sale en docs/OPERACIONES.md («Registros»)', () => {
    const missing = new Set();
    for (const f of SERVER) for (const e of loggedEvents(read(f))) if (!docs.includes(`\`${e}\``) && !docs.includes(e)) missing.add(`${e} (${f})`);
    assert.deepEqual([...missing], [], 'Añade una fila en la tabla de registros de docs/OPERACIONES.md');
  });
  it('el buscador de eventos los encuentra (con nivel fijo o variable)', () => {
    assert.deepEqual(loggedEvents("log('aviso', 'uno', {});\nlog(mal ? 'aviso' : 'info', 'dos', { x: 'tres' });\nfunction log(nivel, evento) {}"), ['uno', 'dos']);
    assert.ok(loggedEvents(read('src/informe.js')).includes('informe_mes_fallo'));
  });
  it('los niveles son solo info, aviso o error', () => {
    const bad = [];
    for (const f of SERVER) for (const m of read(f).matchAll(/\blog\(\s*'([a-z]+)'/g)) if (!['info', 'aviso', 'error'].includes(m[1])) bad.push(`${f}: ${m[1]}`);
    assert.deepEqual(bad, []);
  });
  it('sin console.* en src/ (solo src/log.js, que es el registro)', () => {
    const bad = list('src', /\.js$/).filter((f) => f !== 'src/log.js' && /\bconsole\.(log|warn|error|info|debug)\(/.test(read(f)));
    assert.deepEqual(bad, []);
  });
});

describe('pruebas: cada archivo de código tiene las suyas', () => {
  // Sin esta misma prueba: nombrar un archivo aquí no es probarlo.
  const tests = [...list('test', /\.test\.js$/), ...list('test-web', /\.m?js$/)].filter((f) => f !== 'test/logs-y-pruebas.test.js').map(read).join('\n');
  for (const f of CODE) {
    it(f, () => {
      const stem = f.split('/').pop().replace(/\.(m?js)$/, '');
      const esc = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Por su nombre de archivo (demo.js, '../src/demo.js', beams-scene.js…), no por un texto que se le parezca.
      const named = new RegExp(`(^|[/'"\`\s(])${esc}\\.m?js\\b`).test(tests);
      assert.ok(named, `${f} no sale en ninguna prueba de test/ ni de test-web/: escribe sus pruebas`);
    });
  }
});
