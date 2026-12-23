/* ==========================================================================
   Indicador «XZ TRADERS <> Señales» (Pine Script v5, de Mario Baezza) en
   1 hora, con sus valores por defecto. Como el Scalping, se calcula aquí, en
   la API: la web solo recibe las velas, las señales y la última operación.

   - ZLMA 15: EMA 15 de (cierre + (cierre − EMA 15)). EMA 30, RSI 14,
     media de volumen 20 y ATR 14 (como ta.ema, ta.rsi y ta.atr).
   - LONG: la ZLMA cruza por encima de la EMA 15, cierre sobre la EMA 30,
     RSI > 50, ZLMA subiendo y volumen > 1,1 × su media. SHORT, al revés.
   - TP1 = SL = 1,5 ATR desde la entrada (al cierre de la vela señal) y
     TP2 = 2 × la distancia del TP1. Caja de 18 velas.
   - Seguimiento de la operación (desde la vela siguiente): ✔ si toca antes
     el TP1, ✖ si toca antes el SL (si una vela toca los dos, cuenta el TP1,
     como en el script). El TP2 se sigue vigilando hasta la siguiente señal,
     salvo que antes saltara el SL. Cada señal nueva sustituye a la anterior.
   - Solo velas cerradas para las señales (el script, en la vela en curso,
     puede cambiar de opinión hasta que cierra).
   - Fibonacci, fases (zigzag) y supertendencia vienen apagados en el script:
     no se dibujan.

   Velas: futuros perpetuos de OKX, como el Scalping.
   ========================================================================== */

import { COINS } from './monedas.js';
import { ema, okxPage, rma } from './scalping.js';

export const INTRADIA = {
  length: 15,
  ema30: 30,
  rsi: 14,
  volLen: 20,
  volMult: 1.1,
  atr: 14,
  slMult: 1.5, // TP1 = SL
  tp2Mult: 2,
  caja: 18, // velas
};

export const INTRADIA_COINS = COINS;
export const INTRADIA_TFS = { 60: { bar: '1H', ms: 3_600_000 } };
const HISTORY = 1200; // 50 días de velas de 1 h
const SHOWN = 500; // las que se mandan a la web (~3 semanas)

const ok = (...values) => values.every((v) => v !== null && v !== undefined && Number.isFinite(v));

// EMA de una serie que empieza con huecos (null): arranca con la media simple
// de los primeros `len` valores, como ta.ema.
function emaFrom(src, len) {
  const start = src.findIndex((v) => v !== null);
  const out = new Array(src.length).fill(null);
  if (start < 0) return out;
  const tail = ema(src.slice(start), len);
  for (let i = 0; i < tail.length; i++) out[start + i] = tail[i];
  return out;
}

function sma(src, len) {
  const out = new Array(src.length).fill(null);
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= len) sum -= src[i - len];
    if (i >= len - 1) out[i] = sum / len;
  }
  return out;
}

// ta.rsi: RMA de subidas y bajadas desde la segunda vela.
export function rsi(close, len) {
  const up = [];
  const down = [];
  for (let i = 1; i < close.length; i++) {
    const ch = close[i] - close[i - 1];
    up.push(Math.max(ch, 0));
    down.push(Math.max(-ch, 0));
  }
  const ru = rma(up, len);
  const rd = rma(down, len);
  return [null, ...ru.map((u, k) => (u === null || rd[k] === null ? null : rd[k] === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / rd[k])))];
}

function trueRange(candles) {
  return candles.map((c, i) => (i === 0 ? c.h - c.l : Math.max(c.h - c.l, Math.abs(c.h - candles[i - 1].c), Math.abs(c.l - candles[i - 1].c))));
}

/**
 * candles: [{ t, o, h, l, c, v, confirmed }] de la más antigua a la última.
 * Devuelve { senales: [{ i, dir }], ops: [...], ultima, stats } (índices de vela).
 * ops: { dir, i, entrada, tp, sl, tp2, tp1Bar, slBar, tp2Bar } (null si no tocó).
 */
export function computeIntradia(candles, cfg = INTRADIA) {
  const n = candles.length;
  const close = candles.map((c) => c.c);
  const emaV = ema(close, cfg.length);
  const zlma = emaFrom(close.map((c, i) => (emaV[i] === null ? null : c + (c - emaV[i]))), cfg.length);
  const ema30 = ema(close, cfg.ema30);
  const r = rsi(close, cfg.rsi);
  const avgVol = sma(candles.map((c) => c.v), cfg.volLen);
  const atr = rma(trueRange(candles), cfg.atr);

  const senales = [];
  const ops = [];
  let op = null;
  for (let i = 1; i < n; i++) {
    const c = candles[i];
    let nueva = 0;
    if (c.confirmed && ok(zlma[i], zlma[i - 1], emaV[i], emaV[i - 1], ema30[i], r[i], avgVol[i], atr[i])) {
      const volOk = c.v > avgVol[i] * cfg.volMult;
      const up = zlma[i] > zlma[i - 1];
      const down = zlma[i] < zlma[i - 1];
      const longC = zlma[i] > emaV[i] && zlma[i - 1] <= emaV[i - 1] && c.c > ema30[i] && r[i] > 50 && up && volOk;
      const shortC = zlma[i] < emaV[i] && zlma[i - 1] >= emaV[i - 1] && c.c < ema30[i] && r[i] < 50 && down && volOk;
      nueva = longC ? 1 : shortC ? -1 : 0;
    }
    if (nueva) {
      // La señal nueva sustituye a la operación anterior.
      const d = atr[i] * cfg.slMult;
      op = { dir: nueva, i, entrada: c.c, tp: c.c + nueva * d, sl: c.c - nueva * d, tp2: c.c + nueva * d * cfg.tp2Mult, tp1Bar: null, slBar: null, tp2Bar: null };
      ops.push(op);
      senales.push({ i, dir: nueva });
      continue;
    }
    if (!op) continue;
    const hi = (p) => (op.dir === 1 ? c.h >= p : c.l <= p);
    const lo = (p) => (op.dir === 1 ? c.l <= p : c.h >= p);
    if (op.tp1Bar === null && op.slBar === null) {
      if (hi(op.tp)) op.tp1Bar = i;
      else if (lo(op.sl)) op.slBar = i;
    }
    if (op.slBar === null && op.tp2Bar === null && hi(op.tp2)) op.tp2Bar = i;
  }

  const stats = { largos: 0, cortos: 0, tp1: 0, sl: 0, tp2: 0 };
  for (const o of ops) {
    o.dir === 1 ? stats.largos++ : stats.cortos++;
    if (o.tp1Bar !== null) stats.tp1++;
    if (o.slBar !== null) stats.sl++;
    if (o.tp2Bar !== null) stats.tp2++;
  }
  return { senales, ops, ultima: ops.at(-1) || null, stats };
}

/** Las últimas HISTORY velas de 1 h (con `previous`, solo las más recientes). */
export async function fetchIntradiaCandles(coin, tf, previous = null, fetchImpl = fetch) {
  const { bar, ms } = INTRADIA_TFS[tf];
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

const round = (x) => (x === null || x === 0 ? x : Number(x.toPrecision(8)));

// Lo que se manda a la web.
export function intradiaView(coin, tf, candles, now = Date.now()) {
  const r = computeIntradia(candles);
  const ms = INTRADIA_TFS[tf].ms;
  const start = Math.max(0, candles.length - SHOWN);
  const sec = (i) => Math.round((candles[i]?.t ?? candles.at(-1).t + (i - candles.length + 1) * ms) / 1000);
  const u = r.ultima;
  const last24 = { largos: 0, cortos: 0 };
  for (const s of r.senales) if (candles[s.i].t >= now - 86_400_000) s.dir === 1 ? last24.largos++ : last24.cortos++;
  return {
    coin,
    tf,
    updated: now,
    velas: candles.slice(start).map((c) => [Math.round(c.t / 1000), c.o, c.h, c.l, c.c]),
    senales: r.senales.filter((s) => s.i >= start).map((s) => ({ t: sec(s.i), dir: s.dir })),
    ultima: u && {
      dir: u.dir,
      desde: sec(u.i),
      hasta: sec(u.i + INTRADIA.caja),
      entrada: round(u.entrada),
      tp: round(u.tp),
      sl: round(u.sl),
      tp2: round(u.tp2),
      tp1: u.tp1Bar === null ? null : sec(u.tp1Bar),
      slTocado: u.slBar === null ? null : sec(u.slBar),
      tp2Tocado: u.tp2Bar === null ? null : sec(u.tp2Bar),
    },
    stats: { ...r.stats, dias: Math.round((candles.length * ms) / 86_400_000), hoy: last24 },
    config: { slMult: INTRADIA.slMult, tp2Mult: INTRADIA.tp2Mult },
  };
}
