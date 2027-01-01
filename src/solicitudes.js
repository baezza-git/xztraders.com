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

import { layout, siteUrl } from './cuentas.js';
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

// ---------- Correo al socio cuando el dueño aprueba su cashback

// Botón del correo: los futuros de LBANK (el mismo que «Operar en LBANK» del panel).
export const CB_TRADE_LINK = 'https://www.lbank.com/futures/btcusdt';
// LBANK paga el cashback de un día suyo (desde las 00:00 de China) al día
// siguiente a las 10:02 de China: 1 día y 10 h 2 min después de empezar.
const PAY_AFTER_MS = DAY_MS + (10 * 60 + 2) * 60_000;
const madrid = (ms, opts) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...opts }).format(ms);

/**
 * «Cashback aprobado» (lo pidió el dueño el 1-1-2027): avisa al socio y le anima
 * a operar, ahora más barato. `desde`: cb_desde (ms), el inicio del día de LBANK
 * desde el que cuenta. Cifras del ejemplo con la calculadora de la web
 * (0,06 % de comisión por lado, 10 % de vuelta), con «≈» y redondeadas a la baja.
 */
export function cashbackApprovedEmail(env, { desde }) {
  const site = siteUrl(env);
  const dia = madrid(desde, { day: 'numeric', month: 'long' });
  const hora = madrid(desde, { hour: 'numeric', minute: '2-digit' });
  const firstPay = desde + PAY_AFTER_MS;
  const payDia = madrid(firstPay, { day: 'numeric', month: 'long' });
  const payHora = madrid(firstPay, { hour: 'numeric', minute: '2-digit' });
  return {
    subject: 'Cashback aprobado: es hora de operar más barato · XZ TRADERS',
    ...layout(env, {
      kicker: 'Cashback aprobado',
      preheader: `Desde el ${dia} recuperas el 10 % de la comisión de tus futuros en LBANK, cada día y en USDT.`,
      title: 'Tu cashback del 10 % ya está aprobado',
      intro: [
        `¡Enhorabuena! Hemos aprobado tu solicitud. Desde el ${dia} a las ${hora} (hora de España), cada operación de futuros que hagas en LBANK te devuelve el 10 % de la comisión.`,
        'Es el momento de operar más barato: las mismas operaciones, pagando menos comisión. Y cuanto más operes, más recuperas.',
        'Un ejemplo: con 100 USDT a x10 (una posición de 1.000 USDT), abrir y cerrar paga ≈ 1,20 USDT de comisión y recuperas ≈ 0,12 USDT. Con 10 operaciones al día son ≈ 1,20 USDT al día, ≈ 36 USDT al mes.',
      ],
      points: [
        'El 10 % de la comisión de tus futuros en LBANK, cada día.',
        `Pago automático en USDT: LBANK te lo manda al día siguiente a las ${payHora} (hora de España). El primero, el ${payDia}.`,
        'Sigues lo que llevas en tu panel, en «Cashback».',
        'Tu volumen también sube tu rango de trader y cuenta para el Ranking semanal.',
      ],
      button: 'Operar en LBANK',
      link: CB_TRADE_LINK,
      foot: `Tu cashback, en tu panel: ${site}/socios/cashback/. Lo que operaste antes del ${dia} a las ${hora} no cuenta.`,
      note: 'El cashback es el 10 % de la comisión que pagas en LBANK. No es un pago ni una ganancia asegurada. Operar con futuros tiene riesgo: puedes perder dinero. Opera solo con lo que puedas permitirte perder. No es una recomendación de inversión.',
    }),
  };
}
