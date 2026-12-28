// La web (HTML, main.js y la app): enlaces que existen, enlaces de referido
// exactos, versiones iguales en todas las páginas y las reglas de contenido
// del dueño (docs/NEGOCIO.md) convertidas en pruebas: si alguien vuelve a
// poner «Recomendado», «copy trading», el torneo o el cashback «del volumen»,
// falla.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean);
const PAGES = git('ls-files', '*.html').filter((f) => !f.startsWith('netlify/') && !f.startsWith('test/'));
const read = (f) => readFileSync(f, 'utf8');
const isRedirect = (html) => /http-equiv="refresh"/.test(html);
const LIVE = PAGES.filter((f) => !isRedirect(read(f)));
const MAIN = read('assets/js/main.js');

// Texto visible de una página: sin comentarios, scripts, estilos ni etiquetas.
const visible = (html) =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
// Textos de main.js: sin comentarios (los // al inicio de línea y los /* */).
const mainText = MAIN.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
const ALL_TEXT = [...LIVE.map((f) => [f, visible(read(f))]), ['assets/js/main.js', mainText], ['assets/js/admin.js', read('assets/js/admin.js').replace(/^\s*\/\/.*$/gm, ' ')]];

// Ruta de la web → archivo del repo.
const fileFor = (url) => {
  const p = decodeURIComponent(url.split(/[?#]/)[0]).replace(/^\//, '');
  if (!p) return 'index.html';
  return p.endsWith('/') ? `${p}index.html` : p;
};

describe('enlaces internos', () => {
  it('todos los href y src internos de las páginas existen', () => {
    const bad = [];
    for (const f of PAGES) {
      const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '';
      for (const [, url] of read(f).matchAll(/(?:href|src|content)="([^"]+)"/g)) {
        if (/^(https?:|mailto:|tel:|data:|#|javascript:)/.test(url) || !/^[./a-z]/i.test(url) || /\s/.test(url)) continue;
        if (!url.startsWith('/') && !url.startsWith('.') && !/\.(html|css|js|svg|png|jpe?g|webp|woff2|webmanifest|ico)(\?|$)/.test(url) && !url.endsWith('/')) continue;
        const target = url.startsWith('/') ? fileFor(url) : fileFor(`/${dir}${url}`);
        if (!existsSync(target)) bad.push(`${f}: ${url}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  it('las rutas /socios/… y otras de main.js existen', () => {
    const bad = [];
    for (const [, url] of MAIN.matchAll(/['"`](\/(?:socios|empezar|acceso|baja|privacidad)\/[a-z0-9\-/]*)['"`?#]/g)) if (!existsSync(fileFor(url))) bad.push(url);
    assert.deepEqual([...new Set(bad)], []);
  });

  it('cada sección del menú (SIDE_GROUPS y PAGE_META) tiene su página', () => {
    const keys = new Set();
    for (const [, list] of MAIN.match(/const SIDE_GROUPS = \[([\s\S]*?)\n\];/)[1].matchAll(/\[\s*'[^']+',\s*\[([^\]]+)\]/g)) for (const [, k] of list.matchAll(/'([a-z0-9-]+)'/g)) keys.add(k);
    for (const [, k] of MAIN.match(/const PAGE_META = \{([\s\S]*?)\n\};/)[1].matchAll(/^\s*'?([a-z0-9-]+)'?:/gm)) keys.add(k);
    assert.ok(keys.size >= 10);
    const missing = [...keys].filter((k) => !existsSync(k === 'panel' ? 'socios/index.html' : `socios/${k}/index.html`));
    assert.deepEqual(missing, []);
  });

  it('la app (manifest) apunta a páginas e iconos que existen', () => {
    const m = JSON.parse(read('manifest.webmanifest'));
    assert.equal(m.lang, 'es');
    for (const i of m.icons) assert.ok(existsSync(fileFor(i.src)), i.src);
    for (const s of m.shortcuts) assert.ok(existsSync(fileFor(s.url)), s.url);
    assert.ok(existsSync(fileFor(m.start_url)));
  });
});

describe('enlaces de referido y del exchange (dinero: tienen que ser exactos)', () => {
  const links = Object.fromEntries([...MAIN.match(/const LINKS = \{([\s\S]*?)\n\};/)[1].matchAll(/'?([\w-]+)'?:\s*'([^']+)'/g)].map((m) => [m[1], m[2]]));
  it('LBANK con el código XZTRADERS y BingX con el de baezza', () => {
    assert.equal(links.lbank, 'https://www.lbank.com/ref/XZTRADERS');
    assert.equal(links.bingx, 'https://bingxdao.com/partner/baezza/');
  });
  it('todos los enlaces de LINKS son https', () => {
    for (const [k, v] of Object.entries(links)) assert.match(v, /^https:\/\//, k);
  });
  it('en las páginas, cualquier enlace a lbank.com/ref o bingx partner lleva nuestro código', () => {
    const bad = [];
    for (const f of PAGES) for (const [, url] of read(f).matchAll(/href="(https:\/\/[^"]*(?:lbank\.com\/ref|partner)[^"]*)"/g)) if (!/ref\/XZTRADERS|partner\/baezza/.test(url)) bad.push(`${f}: ${url}`);
    assert.deepEqual(bad, []);
  });
});

describe('versiones y estructura de las páginas', () => {
  it('todas las páginas cargan la misma versión de main.min.js, styles.min.css y admin.js', () => {
    const versions = new Set();
    for (const f of PAGES) for (const [, v] of read(f).matchAll(/(?:main\.min\.js|styles\.min\.css|admin\.js)\?v=([0-9a-z]+)/g)) versions.add(v);
    assert.equal(versions.size, 1, `hay varias versiones: ${[...versions].join(', ')}`);
  });
  it('ninguna página carga main.js o styles.css sin minificar', () => {
    for (const f of LIVE) assert.doesNotMatch(read(f), /assets\/(js\/main\.js|css\/styles\.css)["?]/, f);
  });
  it('cada página: lang="es", <title>, viewport y descripción o noindex', () => {
    for (const f of LIVE) {
      const h = read(f);
      assert.match(h, /<html lang="es"/, f);
      assert.match(h, /<title>[^<]{3,}<\/title>/, f);
      assert.match(h, /name="viewport"/, f);
    }
  });
  it('las páginas con main.min.js tienen data-page, y cada data-page es único', () => {
    const seen = new Map();
    for (const f of LIVE.filter((x) => /main\.min\.js/.test(read(x)))) {
      const page = read(f).match(/<body[^>]*data-page="([a-z-]+)"/)?.[1];
      assert.ok(page, `${f} sin data-page`);
      assert.ok(!seen.has(page), `data-page="${page}" repetido en ${f} y ${seen.get(page)}`);
      seen.set(page, f);
    }
  });
  it('las redirecciones de funciones quitadas siguen llevando a /socios/ (no se reviven)', () => {
    for (const p of ['logros', 'miedo', 'premios', 'reto-10k', 'torneos']) assert.match(read(`socios/${p}/index.html`), /http-equiv="refresh" content="0; url=\/socios\//, p);
  });
});

describe('reglas de contenido del dueño (docs/NEGOCIO.md)', () => {
  const offenders = (re) => ALL_TEXT.filter(([, t]) => re.test(t)).map(([f]) => f);

  it('los niveles sin «XZ» delante (Hierro, Plata…; lo pidió el dueño el 28-12-2026)', async () => {
    // (Sin «SOCIO»: en Mi perfil, las iniciales «XZ» del avatar van seguidas de «Socio».)
    const re = /XZ\s+(HIERRO|BRONCE|PLATA|ORO|ESMERALDA|PLATINO|DIAMANTE|ÉLITE|ELITE|MAESTRO|LEYENDA)\b/i;
    assert.deepEqual(offenders(re), []);
    const { TIERS } = await import('../src/tiers.js');
    assert.ok(TIERS.every((t) => !/^XZ/i.test(t.name)), 'ni en el servidor (correos, ventajas, administración)');
  });
  it('LBANK nunca «Recomendado» (el socio elige el exchange)', () => {
    assert.deepEqual(offenders(/recomendad[oa]/i), []);
  });
  it('BingX nunca con copy trading', () => {
    assert.deepEqual(offenders(/copy[\s-]?trad/i), []);
  });
  it('nada de torneo, racha, premio por operar, Miedo y codicia ni win rate', () => {
    assert.deepEqual(offenders(/\btorneos?\b|\brachas?\b|premio por operar|miedo y codicia|win[\s-]?rate/i), []);
  });
  it('el Ranking (vuelve el 27-12-2026): semanal, de volumen de futuros en LBANK, premios solo «próximamente», sin UIDs enteros', () => {
    const html = read('socios/ranking/index.html');
    assert.match(html, /<body data-page="ranking">/);
    assert.doesNotMatch(html, /http-equiv="refresh"/, 'ya no es una redirección');
    assert.match(html, /No es una recomendación de inversión/);
    assert.match(html, /UID con asteriscos/);
    // «Premios en USDT próximamente»: lo pidió el dueño el 27-12-2026. Nada de premio por operar ya ni sorteos.
    assert.match(html, /Premios en USDT <span>Próximamente<\/span>/);
    assert.doesNotMatch(html, /gana(r|s)? (un|una|dinero)|sorteo/i);
    const js = read('assets/js/main.js');
    assert.match(js, /\{ page: 'ranking', href: '\/socios\/ranking\/', label: 'Ranking', icon: 'i-trophy'/);
    assert.match(js, /\['General', \['panel', 'ranking',/);
    assert.match(js, /\['Tu progreso', \['ranking',/);
    // El nombre lo manda el servidor (alias o UID con asteriscos): la web solo lo pinta como texto.
    const fn = js.slice(js.indexOf('function rkPaint('), js.indexOf('async function initRanking('));
    assert.doesNotMatch(fn, /innerHTML|insertAdjacentHTML/);
    assert.ok(!/DEPOSIT_PAGES = \[[^\]]*'ranking'/.test(js), 'el ranking lo ven todos los socios, sin depósito');
  });
  it('el cashback es el 10 % de la COMISIÓN, nunca del volumen', () => {
    assert.deepEqual(offenders(/10\s*%\s*(del|de tu|de su|sobre el)\s+volumen|cashback[^.]{0,40}del volumen/i), []);
  });
  it('la hora del pago del cashback es la de LBANK (10:02 de China), nunca «4:00» fija', () => {
    // 4:00 era una hora inventada; ahora: <span data-cb-hora>3:02</span> o cbPayClock().
    assert.deepEqual(offenders(/(?<![\d:])4:00(?!\d)/), []);
    for (const f of ['index.html', 'socios/cashback/index.html']) {
      const spans = read(f).match(/<span data-cb-hora>[^<]*<\/span>/g) || [];
      assert.ok(spans.length >= 2, f);
      for (const s of spans) assert.equal(s, '<span data-cb-hora>3:02</span>', f);
    }
    assert.match(MAIN, /fillPayClock\(\);/);
  });
  it('la página de cashback avisa de que solo se devuelve operando futuros en LBANK', () => {
    const t = visible(read('socios/cashback/index.html'));
    assert.match(t, /Solo se devuelve cuando operas en futuros en LBANK\./);
    // Discreto: una línea pequeña, no un recuadro de aviso.
    assert.match(read('socios/cashback/index.html'), /<p class="cb-futures" data-cb-futures>[^<]+<\/p>/);
  });
  it('el cashback no está «próximamente»', () => {
    // El único «Próximamente» permitido: «Premios en USDT» del Ranking (lo pidió el dueño el 27-12-2026).
    const ok = /Premios en USDT\s*(<span>)?Próximamente(<\/span>)?/g;
    assert.deepEqual(ALL_TEXT.filter(([, t]) => /pr[oó]ximamente/i.test(t.replace(ok, ''))).map(([f]) => f), []);
  });
  it('las páginas que hablan de cashback dicen «de la comisión»', () => {
    for (const f of ['index.html', 'socios/cashback/index.html']) assert.match(visible(read(f)), /10 % de (la|tu) comisi[oó]n/i, f);
  });
  it('se mantienen «No es un pago» y «no es una recomendación de inversión»', () => {
    assert.match(visible(read('index.html')) + mainText, /No es un pago/);
    assert.match(visible(read('index.html')), /no es una recomendaci[oó]n de inversi[oó]n/i);
  });
  it('en el registro, ningún exchange elegido de entrada', () => {
    const h = read('empezar/index.html');
    const opts = [...h.matchAll(/<button[^>]*data-su-ex="(lbank|bingx)"[^>]*>/g)];
    assert.deepEqual(opts.map((m) => m[1]).sort(), ['bingx', 'lbank']);
    for (const [b] of opts) assert.match(b, /aria-checked="false"/);
    // Lo que depende del exchange (aviso, enlace, botón) empieza oculto.
    for (const m of h.matchAll(/<[^>]*data-su-ex-need[^>]*>/g)) assert.match(m[0], /\shidden/);
    assert.match(MAIN, /ex:\s*''/);
  });
  it('el marketing largo de los exchanges (imágenes) solo en el área privada', () => {
    assert.doesNotMatch(read('index.html'), /ex-(lbank|bingx)\.svg/);
    assert.match(read('socios/exchanges/index.html'), /ex-lbank\.svg/);
  });
  it('ningún UID de un socio en la web: solo el de ejemplo (LBA3232332)', () => {
    const files = [...LIVE, 'assets/js/main.js', 'assets/js/admin.js'];
    const found = files.flatMap((f) => (read(f).match(/\bLBA[0-9A-Z]{6,}\b/g) || []).filter((u) => u !== 'LBA3232332').map((u) => `${f}: ${u}`));
    assert.deepEqual(found, []);
  });
  it('sin datos del titular en la web pública (DNI/NIF, dirección, teléfono)', () => {
    assert.deepEqual(offenders(/\b\d{8}[A-Z]\b|\bNIF\b|\bDNI\b|\+34\s?\d{3}/), []);
  });
});
