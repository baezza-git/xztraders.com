/* ==========================================================================
   Torneo semanal: clasificación, UID ocultos y semanas. Es la misma lógica que
   tenía el repositorio torneos-lbank (scripts/lib.mjs y scripts/publicar.mjs),
   ahora dentro de la API de socios.
   ========================================================================== */

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Clasificación: por volumen de la semana, de mayor a menor. Empate: el orden
// de la lista de LBANK. Sin volumen no hay puesto.
// ---------------------------------------------------------------------------

// Con volumen mínimo, quien no llega no cobra aunque esté entre los primeros.
export function rankTraders(traders, prizes = [], minimum = 0) {
  return traders
    .map((t, order) => ({ t, order }))
    .filter(({ t }) => t.volumen > 0)
    .sort((a, b) => b.t.volumen - a.t.volumen || a.order - b.order)
    .map(({ t }, i) => ({ ...t, puesto: i + 1, premio: t.volumen >= minimum ? prizes[i] ?? 0 : 0 }));
}

// Premios y volumen mínimo para cobrar premio de una semana (ver config.js).
export function weekRules(config, id) {
  const special = config.premios_especiales?.[id];
  if (special) return { premios: special, minimo: 0, especiales: true };
  if (config.premios_desde && config.premios_anteriores && String(id) < config.premios_desde) return { premios: config.premios_anteriores, minimo: 0, especiales: false };
  return { premios: config.premios ?? [], minimo: Number(config.volumen_minimo_premio) || 0, especiales: false };
}

// ---------------------------------------------------------------------------
// UID: se publica oculto ("LBA***4090": prefijo y 4 últimos).
// ---------------------------------------------------------------------------

export function maskUid(uid, visible = 4) {
  const s = String(uid);
  if (s.length <= 4) return `${s[0]}***`;
  const prefix = /^[A-Za-z]{3}/.exec(s);
  if (prefix && s.length >= 8) return `${s.slice(0, 3)}***${s.slice(-Math.min(visible, s.length - 4))}`;
  const n = s.length >= 8 ? 3 : 2;
  return `${s.slice(0, n)}***${s.slice(-n)}`;
}

// Si dos UID distintos quedan iguales ("LBA***2577" dos veces), a esos se les
// enseña un carácter final más hasta que se distingan; el resto, igual.
export function maskUids(uids) {
  const visible = uids.map(() => 4);
  for (;;) {
    const masked = uids.map((u, i) => maskUid(u, visible[i]));
    const groups = new Map();
    masked.forEach((m, i) => groups.set(m, [...(groups.get(m) ?? []), i]));
    let changed = false;
    for (const indices of groups.values()) {
      const distinct = new Set(indices.map((i) => String(uids[i]))).size > 1;
      if (!distinct || indices.some((i) => maskUid(uids[i], visible[i] + 1) === masked[i])) continue;
      indices.forEach((i) => (visible[i] += 1));
      changed = true;
    }
    if (!changed) return masked;
  }
}

// ---------------------------------------------------------------------------
// Semanas ISO (lunes 00:00 – domingo 23:59) en la hora del torneo (UTC+8, como
// LBANK agrupa el volumen de cada día). Identificador: 2026-S44.
// ---------------------------------------------------------------------------

export function weekIdOf(ms, zoneHours = 8) {
  const local = new Date(ms + zoneHours * 3_600_000);
  const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const week = Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY_MS + 1) / 7);
  return `${d.getUTCFullYear()}-S${String(week).padStart(2, '0')}`;
}

export function parseWeekId(id) {
  const m = /^(\d{4})-S(\d{1,2})$/i.exec(String(id).trim());
  if (!m) throw new Error(`Semana no válida: "${id}"`);
  return { year: Number(m[1]), week: Number(m[2]) };
}

// Fechas (AAAA-MM-DD) del lunes y el domingo de la semana.
export function weekDates(id) {
  const { year, week } = parseWeekId(id);
  const jan4 = Date.UTC(year, 0, 4);
  const monday1 = jan4 - ((new Date(jan4).getUTCDay() || 7) - 1) * DAY_MS;
  const start = monday1 + (week - 1) * 7 * DAY_MS;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  return { inicio: iso(start), fin: iso(start + 6 * DAY_MS) };
}

// Instantes (ms) de lunes 00:00:00.000 a domingo 23:59:59.999 en la zona del torneo.
export function weekBounds(id, zoneHours = 8) {
  const from = Date.parse(`${weekDates(id).inicio}T00:00:00Z`) - zoneHours * 3_600_000;
  return { from, to: from + 7 * DAY_MS - 1 };
}

export const previousWeekId = (id, zoneHours = 8) => weekIdOf(weekBounds(id, zoneHours).from - 1, zoneHours);

// Instante de los resultados definitivos de una semana: el lunes siguiente a la
// hora de config.cierre_definitivo ({ hora: "09:00", zona: "Europe/Madrid" }).
export function finalResultsAt(id, config) {
  const c = config.cierre_definitivo;
  if (!c?.hora) return null;
  const [hh, mm = 0] = String(c.hora).split(':').map(Number);
  const sunday = Date.parse(`${weekDates(id).fin}T00:00:00Z`);
  const wall = sunday + DAY_MS + hh * 3_600_000 + mm * 60_000;
  const f = new Intl.DateTimeFormat('en-US', { timeZone: c.zona || 'UTC', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const offset = (ms) => {
    const p = {};
    f.formatToParts(new Date(ms)).forEach((x) => (p[x.type] = Number(x.value)));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - Math.floor(ms / 60_000) * 60_000;
  };
  return wall - offset(wall - offset(wall)); // dos pasadas por los cambios de hora
}

// ---------------------------------------------------------------------------
// Una semana publicada: la clasificación con los UID ocultos (lo que ven los
// socios) y la lista con los UID completos (solo para pagar los premios).
// ---------------------------------------------------------------------------

export function buildWeek(traders, { id, config, provisional, prueba = false, prizes, minimum, nota = null, now = Date.now() }) {
  const rules = weekRules(config, id);
  prizes = prizes ?? rules.premios;
  minimum = prueba ? 0 : minimum ?? rules.minimo;
  const { inicio, fin } = weekDates(id);
  const ranked = rankTraders(traders, prizes, minimum);
  const noVolume = traders.filter((t) => !(t.volumen > 0));
  const all = [...ranked, ...noVolume].map((t) => String(t.uid));
  const masked = new Map();
  (config.mostrar_uid_completo ? all : maskUids(all)).forEach((m, i) => masked.set(all[i], m));
  const row = (t, puesto, premio) => ({ puesto, uid: masked.get(String(t.uid)), volumen: puesto ? t.volumen : 0, operaciones: null, dias_activos: null, premio });
  const week = {
    id,
    inicio,
    fin,
    estado: provisional ? 'en_curso' : 'finalizada',
    demo: false,
    prueba,
    actualizado: new Date(now).toISOString(),
    nota,
    moneda: config.moneda_premio || 'USDT',
    premios: prizes,
    premios_especiales: rules.especiales && !prueba,
    volumen_minimo_premio: minimum,
    total_participantes: ranked.length,
    total_inscritos: ranked.length + noVolume.length,
    volumen_total: ranked.reduce((sum, t) => sum + t.volumen, 0),
    participantes: [...ranked.map((t) => row(t, t.puesto, t.premio)), ...noVolume.map((t) => row(t, null, 0))],
  };
  const full = ranked.map((t) => ({ puesto: t.puesto, uid: String(t.uid), uidOculto: masked.get(String(t.uid)), volumen: t.volumen, premio: t.premio }));
  return { week, full };
}

// Dentro de una semana el volumen acumulado solo sube. Si baja más de un 10 %
// respecto a lo ya publicado, lo más probable es un fallo de LBANK.
export function volumeDropError(traders, published, margin = 0.9) {
  if (!published?.volumen_total) return null;
  const total = traders.reduce((sum, t) => sum + (t.volumen > 0 ? t.volumen : 0), 0);
  return total < published.volumen_total * margin
    ? `El volumen total ha bajado de ${Math.round(published.volumen_total)} a ${Math.round(total)} USDT respecto a lo publicado: parece un fallo de LBANK y no se publica.`
    : null;
}
