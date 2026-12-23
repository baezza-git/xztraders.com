/* ==========================================================================
   Indicador «XZ TRADERS <スキャ> Scalping 1m/5m» (traducido de Pine Script v6),
   con sus valores por defecto. Se calcula aquí, en la API, para que la lógica
   no esté en la web: el navegador solo recibe las velas, las dos EMAs, los
   cruces y las operaciones (zonas TP/SL y resultado).

   - Banda EMA 9 / 21 y ATR 14 (EMA y RMA arrancan con la media simple, como
     ta.ema y ta.atr de TradingView).
   - Lunes a viernes, modo TENDENCIA: ruptura de la banda + vela envolvente.
     Sábado y domingo, modo REVERSIÓN: precio estirado fuera de la banda + pin
     bar o envolvente (días según Europe/Madrid).
   - TP y SL por apalancamiento: 52x, ±12 % de ROE = 12 / 52 = 0,231 % del precio.
   - Una operación a la vez: entra al cierre de la vela señal (solo velas
     cerradas), TP/SL desde la vela siguiente y, si una vela toca los dos, SL.
   - Se dibujan las zonas de las 5 últimas operaciones; las estadísticas
     (largos / cortos de hoy y del histórico) cuentan todas.

   Velas: futuros perpetuos de OKX (LBANK no publica las velas de sus futuros).
   ========================================================================== */

import { COINS } from './monedas.js';

export const SCALPING = {
  zona: 'Europe/Madrid',
  emaRapida: 9,
  emaLenta: 21,
  atr: 14,
  // Price action
  tendEnv: true,
  tendPin: false,
  revEnv: true,
  revPin: true,
  pinMecha: 0.6,
  pinOpuesta: 0.25,
  pinRangoMin: 0.5,
  envCuerpoMin: 0.3,
  envTol: 0.1,
  // Tendencia
  maxExt: 1.0,
  usarPend: true,
  pendLen: 5,
  // Reversión
  revDist: 1.0,
  usarPlano: false,
  planoLen: 20,
  planoMax: 2.0,
  // TP / SL por apalancamiento
  apal: 52,
  roeTP: 12,
  roeSL: 12,
  slBuf: 0.1,
  slMin: 0.5,
  slMax: 3.0,
  // Filtros
  atrMinPct: 0.01,
  atrMaxPct: 0.5,
  velaMax: 3.0,
  cooldown: 3,
  // Visual
  nOps: 1, // en el gráfico de la web, solo la última operación
};

export const SCALPING_COINS = COINS;
export const SCALPING_TFS = { 1: { bar: '1m', ms: 60_000 }, 5: { bar: '5m', ms: 300_000 } };
const HISTORY = 1200; // velas para calcular (las primeras sirven de arranque de EMAs y ATR)
const SHOWN = 600; // velas que se envían a la web

// EMA (alpha = 2 / (n + 1)) o RMA (alpha = 1 / n), arrancando con la media simple.
function smoothed(src, len, alpha) {
  const out = new Array(src.length).fill(null);
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    if (i < len - 1) {
      sum += src[i];
      continue;
    }
    if (i === len - 1) {
      sum += src[i];
      out[i] = sum / len;
    } else out[i] = alpha * src[i] + (1 - alpha) * out[i - 1];
  }
  return out;
}
export const ema = (src, len) => smoothed(src, len, 2 / (len + 1));
export const rma = (src, len) => smoothed(src, len, 1 / len);

function trueRange(candles) {
  return candles.map((c, i) => (i === 0 ? c.h - c.l : Math.max(c.h - c.l, Math.abs(c.h - candles[i - 1].c), Math.abs(c.l - candles[i - 1].c))));
}

// Día (AAAAMMDD) y día de la semana (0 = domingo) en la zona horaria del indicador.
function dayInfo(zone) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return (ts) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
    return { key: Number(`${p.year}${p.month}${p.day}`), weekday: WD[p.weekday] };
  };
}

const ok = (...values) => values.every((v) => v !== null && v !== undefined && Number.isFinite(v));

/**
 * candles: [{ t (ms, apertura), o, h, l, c, confirmed }] de la más antigua a la última.
 * Devuelve { emaR, emaL, cruces, ops, abierta, stats, modo } (índices de vela).
 */
export function computeScalping(candles, cfg = SCALPING) {
  const n = candles.length;
  const close = candles.map((c) => c.c);
  const emaR = ema(close, cfg.emaRapida);
  const emaL = ema(close, cfg.emaLenta);
  const atr = rma(trueRange(candles), cfg.atr);
  const day = dayInfo(cfg.zona);
  const days = candles.map((c) => day(c.t));
  const movTP = cfg.roeTP / cfg.apal; // % del precio hasta el TP
  const movSL = cfg.roeSL / cfg.apal;

  const stats = () => ({ largos: 0, cortos: 0 });
  const registrar = (s, dir) => (dir === 1 ? s.largos++ : s.cortos++);
  const total = stats();
  let hoy = stats();
  let claveHoy = null;
  let pos = null; // { dir, entrada, tp, sl, dia, bar, op }
  let ultSenal = null;
  const ops = []; // { dir, desde, hasta, entrada, tp, sl, resultado, barResultado }
  const cruces = [];

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const a = atr[i];
    const clave = days[i].key;
    if (claveHoy === null || clave !== claveHoy) {
      hoy = stats();
      claveHoy = clave;
    }

    // Cruces de las EMAs, en el punto exacto donde se cortan.
    if (i > 0 && ok(emaR[i], emaL[i], emaR[i - 1], emaL[i - 1])) {
      const alc = emaR[i] > emaL[i] && emaR[i - 1] <= emaL[i - 1];
      const baj = emaR[i] < emaL[i] && emaR[i - 1] >= emaL[i - 1];
      if (alc || baj) {
        const difAct = emaR[i] - emaL[i];
        const difAnt = emaR[i - 1] - emaL[i - 1];
        const frac = difAnt !== difAct ? difAnt / (difAnt - difAct) : 1;
        cruces.push({ bar: frac >= 0.5 ? i : i - 1, precio: emaR[i - 1] + frac * (emaR[i] - emaR[i - 1]), alcista: alc });
      }
    }

    // 1) La operación abierta: TP / SL (desde la vela siguiente a la entrada).
    if (pos && i > pos.bar) {
      const tocaSL = pos.dir === 1 ? c.l <= pos.sl : c.h >= pos.sl;
      const tocaTP = pos.dir === 1 ? c.h >= pos.tp : c.l <= pos.tp;
      pos.op.hasta = i;
      if (tocaSL || tocaTP) {
        const gana = !tocaSL;
        registrar(total, pos.dir);
        if (pos.dia === claveHoy) registrar(hoy, pos.dir);
        pos.op.resultado = gana ? 'tp' : 'sl';
        pos.op.barResultado = i;
        pos = null;
      }
    }

    // 2) Señal nueva: solo con la vela cerrada y sin operación abierta.
    if (pos || !c.confirmed || i === 0 || !ok(a, emaR[i], emaL[i], emaR[i - 1], emaL[i - 1])) continue;
    if (ultSenal !== null && i - ultSenal < cfg.cooldown) continue;

    const bandaSup = Math.max(emaR[i], emaL[i]);
    const bandaInf = Math.min(emaR[i], emaL[i]);
    const bandaSupAnt = Math.max(emaR[i - 1], emaL[i - 1]);
    const bandaInfAnt = Math.min(emaR[i - 1], emaL[i - 1]);
    const rango = c.h - c.l;
    const cuerpo = Math.abs(c.c - c.o);
    const mechaSup = c.h - Math.max(c.o, c.c);
    const mechaInf = Math.min(c.o, c.c) - c.l;

    const pinAlc = rango > 0 && mechaInf >= cfg.pinMecha * rango && mechaSup <= cfg.pinOpuesta * rango && rango >= cfg.pinRangoMin * a;
    const pinBaj = rango > 0 && mechaSup >= cfg.pinMecha * rango && mechaInf <= cfg.pinOpuesta * rango && rango >= cfg.pinRangoMin * a;
    const envAlc = c.c > c.o && p.c < p.o && c.c >= p.o && c.o <= p.c + cfg.envTol * a && cuerpo >= cfg.envCuerpoMin * a;
    const envBaj = c.c < c.o && p.c > p.o && c.c <= p.o && c.o >= p.c - cfg.envTol * a && cuerpo >= cfg.envCuerpoMin * a;

    const finde = days[i].weekday === 0 || days[i].weekday === 6;
    const modoTend = !finde;

    // Tendencia: ruptura de la banda + price action
    const pend = emaL[i - cfg.pendLen];
    const pendOkL = !cfg.usarPend || (ok(pend) && emaL[i] > pend);
    const pendOkS = !cfg.usarPend || (ok(pend) && emaL[i] < pend);
    const rupturaL = c.c > bandaSup && (p.c <= bandaSupAnt || c.l <= bandaSup);
    const rupturaS = c.c < bandaInf && (p.c >= bandaInfAnt || c.h >= bandaInf);
    const tendL = emaR[i] > emaL[i] && rupturaL && c.c - bandaSup <= cfg.maxExt * a && pendOkL && ((cfg.tendEnv && envAlc) || (cfg.tendPin && pinAlc));
    const tendS = emaR[i] < emaL[i] && rupturaS && bandaInf - c.c <= cfg.maxExt * a && pendOkS && ((cfg.tendEnv && envBaj) || (cfg.tendPin && pinBaj));

    // Reversión: precio estirado fuera de la banda + price action
    const plano = emaL[i - cfg.planoLen];
    const planoOk = !cfg.usarPlano || (ok(plano) && Math.abs(emaL[i] - plano) <= cfg.planoMax * a);
    const revL = c.l <= bandaInf - cfg.revDist * a && planoOk && ((cfg.revEnv && envAlc) || (cfg.revPin && pinAlc));
    const revS = c.h >= bandaSup + cfg.revDist * a && planoOk && ((cfg.revEnv && envBaj) || (cfg.revPin && pinBaj));

    // Filtros (sin filtro horario y todos los días, como por defecto)
    const atrPct = (a / c.c) * 100;
    const filtrosOk = atrPct >= cfg.atrMinPct && atrPct <= cfg.atrMaxPct && rango <= cfg.velaMax * a;

    const riesgoL = Math.max(c.c - (c.l - cfg.slBuf * a), cfg.slMin * a);
    const riesgoS = Math.max(c.h + cfg.slBuf * a - c.c, cfg.slMin * a);
    const candL = (modoTend ? tendL : revL) && filtrosOk && riesgoL <= cfg.slMax * a;
    const candS = (modoTend ? tendS : revS) && filtrosOk && riesgoS <= cfg.slMax * a;
    if (candL === candS) continue; // ninguna o las dos

    const dir = candL ? 1 : -1;
    const dSL = (c.c * movSL) / 100;
    const dTP = (c.c * movTP) / 100;
    const op = { dir, desde: i, hasta: i + 1, entrada: c.c, tp: c.c + dir * dTP, sl: c.c - dir * dSL, resultado: null, barResultado: null };
    ops.push(op);
    pos = { dir, entrada: c.c, tp: op.tp, sl: op.sl, dia: clave, bar: i, op };
    ultSenal = i;
  }

  const lastDay = days[n - 1];
  return {
    emaR,
    emaL,
    cruces,
    ops: ops.slice(-cfg.nOps),
    abierta: pos && { dir: pos.dir, entrada: pos.entrada, tp: pos.tp, sl: pos.sl },
    stats: { hoy, total },
    modo: lastDay && (lastDay.weekday === 0 || lastDay.weekday === 6) ? 'reversion' : 'tendencia',
  };
}

// ───────────────────────────── Velas de OKX (futuros perpetuos)

const OKX = 'https://www.okx.com/api/v5/market/candles';

export async function okxPage(coin, bar, { after, limit = 300 } = {}, fetchImpl = fetch) {
  const url = `${OKX}?instId=${coin}-USDT-SWAP&bar=${bar}&limit=${limit}${after ? `&after=${after}` : ''}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
  const body = await res.json();
  if (body.code !== '0' || !Array.isArray(body.data)) throw new Error(`OKX velas: ${body.msg || res.status}`);
  return body.data.map((k) => ({ t: Number(k[0]), o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[5]) || 0, confirmed: k[8] === '1' }));
}

/**
 * Las últimas HISTORY velas. Con `previous` (lo que ya había), solo pide las
 * más recientes y las junta; si no, pide 4 páginas de 300 hacia atrás.
 */
export async function fetchCandles(coin, tf, previous = null, fetchImpl = fetch) {
  const { bar, ms } = SCALPING_TFS[tf];
  const byTime = new Map((previous || []).map((c) => [c.t, c]));
  const fresh = previous?.length && Date.now() - previous.at(-1).t < 250 * ms;
  if (fresh) {
    for (const c of await okxPage(coin, bar, { limit: 300 }, fetchImpl)) byTime.set(c.t, c);
  } else {
    byTime.clear();
    let after = null;
    for (let page = 0; page < Math.ceil(HISTORY / 300); page++) {
      const list = await okxPage(coin, bar, { after, limit: 300 }, fetchImpl);
      if (!list.length) break;
      for (const c of list) byTime.set(c.t, c);
      after = list.at(-1).t;
    }
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t).slice(-HISTORY);
}

// 8 cifras significativas: vale para BTC (60.000) y para PEPE (0,0000036).
const round = (x) => (x === null || x === 0 ? x : Number(x.toPrecision(8)));

// Lo que se manda a la web: las últimas SHOWN velas y lo que cae dentro.
export function scalpingView(coin, tf, candles, now = Date.now()) {
  const r = computeScalping(candles);
  const start = Math.max(0, candles.length - SHOWN);
  const t = (i) => candles[i]?.t ?? candles.at(-1).t + (i - candles.length + 1) * SCALPING_TFS[tf].ms;
  const sec = (i) => Math.round(t(i) / 1000);
  return {
    coin,
    tf,
    updated: now,
    velas: candles.slice(start).map((c) => [Math.round(c.t / 1000), c.o, c.h, c.l, c.c]),
    emaR: r.emaR.slice(start).map((v) => round(v)),
    emaL: r.emaL.slice(start).map((v) => round(v)),
    cruces: r.cruces.filter((x) => x.bar >= start).map((x) => ({ t: sec(x.bar), precio: round(x.precio), alcista: x.alcista })),
    ops: r.ops
      .filter((o) => o.hasta >= start)
      .map((o) => ({
        dir: o.dir,
        desde: sec(Math.max(o.desde, start)),
        hasta: sec(o.hasta),
        entrada: o.entrada,
        tp: round(o.tp),
        sl: round(o.sl),
        resultado: o.resultado,
        tResultado: o.barResultado === null ? null : sec(o.barResultado),
        maxResultado: o.barResultado === null ? null : candles[o.barResultado].h,
      })),
    abierta: r.abierta && { ...r.abierta, tp: round(r.abierta.tp), sl: round(r.abierta.sl) },
    stats: r.stats,
    horas: Math.round((candles.length * SCALPING_TFS[tf].ms) / 3_600_000),
    modo: r.modo,
    config: { apal: SCALPING.apal, roeTP: SCALPING.roeTP, roeSL: SCALPING.roeSL, zona: SCALPING.zona },
  };
}
