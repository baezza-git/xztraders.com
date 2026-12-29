/* ==========================================================================
   Solicitudes de cashback.

   El cashback no es automático: el socio de LBANK lo solicita en
   /socios/cashback/ («Solicitar cashback») y queda «pendiente». El dueño lo
   da de alta en su panel de afiliado de LBANK y lo aprueba a mano en
   /socios/admin/ (o lo rechaza). Cada mañana le llega un Excel con todas
   las solicitudes en el informe diario (src/informe.js).

   - Se guarda en la tabla socios (columnas cb_*, supabase/socios.sql).
   - cb_datos: depósito y volumen del socio en su última visita a Cashback
     (de la sesión, sin llamar otra vez a LBANK).
   - Aprobado: el socio ve su cashback desde el día de LBANK SIGUIENTE a la
     aprobación (cb_desde; empieza a las 17:00 o 18:00 de España). Así nunca
     ve cashback de horas en las que LBANK aún no se lo pagaba.
   ========================================================================== */

import { DAY_MS, dayStart } from './history.js';
import { buildXlsx } from './xlsx.js';

export const CB_STATES = ['pendiente', 'aprobado', 'rechazado'];
export const SNAPSHOT_EVERY_MS = 30 * 60_000; // datos del socio: como mucho cada 30 min

// Desde qué día de LBANK cuenta el cashback de una aprobación hecha en `now`.
export const cashbackFrom = (now) => dayStart(now) + DAY_MS;

// Depósito y volumen del socio (de su sesión) para decidir la aprobación.
export function cashbackSnapshot(stats, now) {
  const n = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : 0);
  return {
    at: now,
    deposito: Boolean(stats?.deposited),
    depositoUsdt: Number.isFinite(stats?.deposit?.amount) ? n(stats.deposit.amount) : null,
    volSemana: n(stats?.week),
    volMes: n(stats?.month),
    volMesAnterior: n(stats?.previousMonth),
    volTotal: n(stats?.lifetime),
    ultimaOperacion: Number.isFinite(stats?.lastTrade) ? stats.lastTrade : null,
    socioDesde: Number.isFinite(stats?.since) ? stats.since : null,
    nivel: typeof stats?.tierId === 'string' ? stats.tierId : null,
  };
}

const ms = (v) => (v ? Date.parse(v) || null : null);

// Lo que ve el socio de su solicitud.
export function cashbackState(account) {
  return {
    estado: CB_STATES.includes(account?.cb_estado) ? account.cb_estado : null,
    solicitado: ms(account?.cb_solicitado_at),
    revisado: ms(account?.cb_revisado_at),
    desde: account?.cb_estado === 'aprobado' ? ms(account?.cb_desde) : null,
  };
}

// Lo que ve el dueño en /socios/admin/ (sin contraseñas ni tokens).
export function adminRow(account) {
  return { id: account.id, email: account.email, exchange: account.exchange, uid: account.uid, ...cashbackState(account), datos: account.cb_datos || null };
}

// ---------- Excel del informe diario

const TZ = 'Europe/Madrid';
const fecha = (t, hora = true) =>
  t
    ? new Intl.DateTimeFormat('es-ES', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', ...(hora ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(t)
    : '';
// Día de LBANK (inicio en UTC+8) como fecha.
const dia = (t) => (t ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Asia/Shanghai', day: '2-digit', month: '2-digit', year: 'numeric' }).format(t) : '');
const ESTADO = { pendiente: 'Pendiente', aprobado: 'Aprobado', rechazado: 'Rechazado' };

const HEAD = ['Estado', 'Solicitado', 'Email', 'Telegram', 'UID LBANK', 'Depósito', 'Depósito USDT', 'Volumen semana', 'Volumen mes', 'Volumen mes anterior', 'Volumen total', 'Última operación', 'Socio desde', 'Revisado', 'Cashback desde', 'Datos del'];
const WIDTHS = [12, 17, 30, 18, 16, 10, 14, 16, 16, 19, 16, 16, 13, 17, 15, 17];

function row(a) {
  const s = cashbackState(a);
  const d = a.cb_datos || {};
  return [
    ESTADO[s.estado] || s.estado,
    fecha(s.solicitado),
    a.email,
    a.telegram ? `https://t.me/${a.telegram.slice(1)}` : '',
    a.uid,
    d.deposito ? 'Sí' : 'No',
    Number.isFinite(d.depositoUsdt) ? d.depositoUsdt : d.deposito ? 'Mín. cumplido' : '',
    d.volSemana ?? '',
    d.volMes ?? '',
    d.volMesAnterior ?? '',
    d.volTotal ?? '',
    dia(d.ultimaOperacion),
    dia(d.socioDesde),
    fecha(s.revisado),
    dia(s.desde),
    fecha(d.at),
  ];
}

// Solo socios de LBANK reales (sin la cuenta master).
const members = (list) => list.filter((a) => a.cb_estado && !a.master && a.exchange === 'lbank');

export function cashbackSummary(list) {
  const all = members(list);
  return { total: all.length, pendientes: all.filter((a) => a.cb_estado === 'pendiente').length, aprobados: all.filter((a) => a.cb_estado === 'aprobado').length, rechazados: all.filter((a) => a.cb_estado === 'rechazado').length };
}

/** Excel con dos hojas: «Pendientes» (las más antiguas primero) y «Todas». */
export function cashbackWorkbook(list) {
  const all = members(list).sort((a, b) => (ms(b.cb_solicitado_at) || 0) - (ms(a.cb_solicitado_at) || 0));
  const pending = all.filter((a) => a.cb_estado === 'pendiente').reverse();
  return buildXlsx([
    { name: 'Pendientes', head: HEAD, rows: pending.map(row), widths: WIDTHS },
    { name: 'Todas', head: HEAD, rows: all.map(row), widths: WIDTHS },
  ]);
}
