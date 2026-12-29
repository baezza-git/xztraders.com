// Busca los `catch` de un archivo JS y devuelve su cuerpo, para comprobar que
// ningún fallo se traga en silencio (test/logs-y-pruebas.test.js).
// No es un analizador completo: salta comentarios, textos y plantillas, y es
// suficiente para el código de este proyecto.

// Recorre el código y devuelve, por cada posición, si es código (true) o está
// dentro de un comentario, texto o plantilla (false).
function codeMask(src) {
  const mask = new Uint8Array(src.length);
  let i = 0;
  const stack = []; // plantillas abiertas: profundidad de llaves dentro de ${}
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
      i++;
      continue;
    }
    if (c === '`' || (c === '}' && stack.length && stack[stack.length - 1] === depth)) {
      if (c === '}') stack.pop();
      i++;
      while (i < src.length && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '$' && src[i + 1] === '{') { stack.push(depth); i += 2; break; }
        i++;
      }
      if (src[i] === '`') i++;
      continue;
    }
    if (c === '/' && /[=(,:;!&|?{}\[]\s*$|return\s*$|^\s*$/.test(src.slice(Math.max(0, i - 12), i).replace(/\n/g, ' '))) {
      // Expresión regular literal.
      let j = i + 1;
      let cls = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') cls = true;
        else if (src[j] === ']') cls = false;
        else if (src[j] === '/' && !cls) break;
        j++;
      }
      if (src[j] === '/') { i = j + 1; while (/[a-z]/i.test(src[i] || '')) i++; continue; }
    }
    if (c === '{') depth++;
    if (c === '}') depth--;
    mask[i] = 1;
    i++;
  }
  return mask;
}

function matchClose(src, mask, open, o, cl) {
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (!mask[i]) continue;
    if (src[i] === o) d++;
    else if (src[i] === cl && --d === 0) return i;
  }
  return -1;
}

const lineOf = (src, i) => src.slice(0, i).split('\n').length;

/**
 * [{ line, kind: 'catch' | '.catch', body }] — body: el cuerpo del catch con
 * sus comentarios (para ver la nota «sin log:»), más la línea anterior.
 */
export function findCatches(src) {
  const mask = codeMask(src);
  const out = [];
  const re = /\bcatch\b/g;
  let m;
  while ((m = re.exec(src))) {
    const at = m.index;
    if (!mask[at]) continue;
    const before = src.slice(0, at).trimEnd();
    const isMethod = before.endsWith('.');
    let i = at + 5;
    while (/\s/.test(src[i])) i++;
    let body;
    if (isMethod) {
      if (src[i] !== '(') continue;
      const end = matchClose(src, mask, i, '(', ')');
      body = src.slice(i, end + 1);
      out.push({ line: lineOf(src, at), kind: '.catch', body });
    } else {
      if (src[i] === '(') i = matchClose(src, mask, i, '(', ')') + 1;
      while (/\s/.test(src[i])) i++;
      if (src[i] !== '{') continue;
      const end = matchClose(src, mask, i, '{', '}');
      body = src.slice(i, end + 1);
      out.push({ line: lineOf(src, at), kind: 'catch', body });
    }
  }
  return out;
}
