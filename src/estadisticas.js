/* ==========================================================================
   Contadores diarios (tabla public.estadisticas de Supabase, ver
   supabase/socios.sql): visitas, registros, entradas, emails enviados y
   errores, por día de Madrid. Los lee el informe diario (src/informe.js).
   Solo números: ni emails, ni IP, ni nada que identifique a nadie.
   ========================================================================== */

import { log } from './log.js';

// Día en Madrid (AAAA-MM-DD).
export const madridDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);

export function supabaseStats(env, fetchImpl = fetch) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return null;
  const base = `${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1`;
  const key = String(env.SUPABASE_SERVICE_KEY).trim();
  const headers = { apikey: key, 'Content-Type': 'application/json', Accept: 'application/json', ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
  return {
    async add(values, now = Date.now()) {
      const res = await fetchImpl(`${base}/rpc/sumar_estadisticas`, { method: 'POST', headers, body: JSON.stringify({ p_dia: madridDay(now), p_valores: values }), signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    },
    async day(dia) {
      const res = await fetchImpl(`${base}/estadisticas?select=clave,valor&dia=eq.${encodeURIComponent(dia)}`, { headers, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Object.fromEntries((await res.json()).map((r) => [r.clave, Number(r.valor)]));
    },
  };
}

export function memoryStats() {
  const days = new Map();
  return {
    days,
    async add(values, now = Date.now()) {
      const d = madridDay(now);
      const day = days.get(d) || {};
      for (const [k, n] of Object.entries(values)) day[k] = (day[k] || 0) + Number(n);
      days.set(d, day);
    },
    day: async (dia) => ({ ...(days.get(dia) || {}) }),
  };
}

// Suma sin romper nada si Supabase falla (queda en el registro).
export async function track(stats, values, now = Date.now()) {
  if (!stats || !values || !Object.keys(values).length) return;
  try {
    await stats.add(values, now);
  } catch (err) {
    log('aviso', 'estadisticas_fallo', { error: err.message });
  }
}

// Ruta de una visita, limpia (sin parámetros ni cosas raras).
export function visitPath(raw) {
  const p = String(raw || '').split(/[?#]/)[0].toLowerCase();
  if (!/^\/[a-z0-9\-/]{0,60}$/.test(p)) return null;
  return p.endsWith('/') ? p : `${p}/`;
}
export const isBot = (ua) => !ua || /bot|crawl|spider|slurp|headless|preview|monitor|lighthouse|curl|wget|python|node-fetch/i.test(ua);
