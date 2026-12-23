/* ==========================================================================
   Dos cosas:
   1. Nivel de socio (TIERS): por el volumen de futuros ACUMULADO desde el
      registro en LBANK. No baja nunca. Algunas ventajas (BENEFITS) van por
      nivel; los indicadores, no: son de todos los que han depositado y han
      hecho su primera operación de futuros.
   2. Objetivos del mes (MONTHLY_GOALS): por el volumen de futuros del mes.
      Premio en USDT en la cuenta de LBANK; el día 1 se empieza de cero.
   Si cambias un nivel u objetivo aquí, cámbialo también en index.html y
   panel/index.html: los tests avisan si no coinciden.
   ========================================================================== */

import { RETO } from './reto.js';
import { buildCashback } from './cashback.js';

// De menor a mayor. `min`: volumen acumulado mínimo en USDT.
export const TIERS = [
  { id: 'socio', name: 'XZ SOCIO', min: 0 },
  { id: 'bronce', name: 'XZ BRONCE', min: 100_000 },
  { id: 'plata', name: 'XZ PLATA', min: 1_000_000 },
  { id: 'oro', name: 'XZ ORO', min: 2_500_000 },
  { id: 'esmeralda', name: 'XZ ESMERALDA', min: 10_000_000 },
  { id: 'platino', name: 'XZ PLATINO', min: 50_000_000 },
  { id: 'diamante', name: 'XZ DIAMANTE', min: 100_000_000 },
  { id: 'elite', name: 'XZ ÉLITE', min: 250_000_000 },
  { id: 'maestro', name: 'XZ MAESTRO', min: 500_000_000 },
  { id: 'leyenda', name: 'XZ LEYENDA', min: 1_000_000_000 },
];

// Guía oficial de LBANK para depositar (se enseña a quien aún no ha depositado).
export const DEPOSIT_GUIDE_URL = 'https://www.lbank.com/es/support/articles/34194005185305';

// Depósito mínimo en LBANK para desbloquear el área de socios (ver
// depositStatus en member.js). Sin él, todo sale bloqueado y sin enlaces.
export const MIN_DEPOSIT = 100; // USDT o USDC

// ¿Bloqueado por no llegar al depósito mínimo? Sin dato (null) no se bloquea.
// Las sesiones antiguas solo tienen `deposited`.
// Exchanges: los socios de LBANK lo tienen todo; los de BingX, solo los
// indicadores. Los premios en USDT, el torneo y el reto, y el resto de
// ventajas, son solo de LBANK.
export const EXCHANGES = { lbank: 'LBANK', bingx: 'BingX' };
export const exchangeOf = (stats) => (stats?.exchange === 'bingx' ? 'bingx' : 'lbank');

export function depositLocked(stats) {
  if (stats?.pending) return true; // UID aún sin comprobar como socio
  if (stats?.deposit) return stats.deposit.ok === false;
  return stats?.deposited === false;
}

/*
 * Objetivos del mes. `min`: volumen de futuros del mes natural (calendario de
 * LBANK, UTC+8). `prize`: USDT que se pagan en la cuenta de LBANK del socio.
 * Solo se paga el objetivo más alto alcanzado en el mes (no se suman).
 */
export const MONTHLY_GOALS = [
  { id: '5m', name: '5M', min: 5_000_000, prize: 100 },
  { id: '15m', name: '15M', min: 15_000_000, prize: 300 },
  { id: '30m', name: '30M', min: 30_000_000, prize: 600 },
  { id: '50m', name: '50M', min: 50_000_000, prize: 1_500 },
  { id: '100m', name: '100M', min: 100_000_000, prize: 2_500 },
];

// El objetivo más alto que alcanza el volumen de un mes, o null.
export function goalForVolume(volume) {
  let goal = null;
  for (const g of MONTHLY_GOALS) if (volume >= g.min) goal = g;
  return goal;
}

// Operación de ejemplo para explicar el volumen: 100 USDT a 52x.
export const EXAMPLE_TRADE = { margin: 100, leverage: 52 };
// Al abrir y al cerrar: 100 × 52 = 5.200 de posición → 10.400 USDT de volumen.
export const EXAMPLE_VOLUME = EXAMPLE_TRADE.margin * EXAMPLE_TRADE.leverage * 2;

/*
 * Indicadores (category 'indicador'): todos para quien ha depositado el mínimo
 * (LBANK o BingX) y ya ha hecho su primera operación de futuros, sea cual sea
 * su nivel. Por eso van todos en el nivel 'socio'.
 * El resto de ventajas se desbloquea desde un nivel (`tier`) y sigue en los superiores.
 * El enlace sale de la variable de entorno `urlEnv` (o, si no está, de `url`)
 * y solo se envía a quien la tiene desbloqueada. Sin enlace configurado, se usa `fallbackUrl` o
 * CONTACT_URL.
 */
export const BENEFITS = [
  {
    id: 'grupo-vip',
    tier: 'socio',
    title: 'Grupo VIP de XZ TRADERS',
    text: 'Señales con entrada, take profit y stop loss, academia gratuita y análisis de mercado, con +500 traders.',
    cta: 'Entrar al grupo VIP',
    urlEnv: 'URL_GRUPO_VIP',
    // Bot de Telegram de xztraders.com: se le manda el UID y da acceso al grupo.
    fallbackUrl: 'https://t.me/xztraders_aibot',
    fallbackCta: 'Pedir acceso a @xztraders_aibot',
  },
  {
    // XZ TRADERS <スキャ> Scalping 1m/5m: el de la estrategia de scalping
    // japonés (/socios/estrategia/).
    id: 'indicador',
    tier: 'socio',
    category: 'indicador',
    title: 'Indicador JAPONÉS',
    text: 'El indicador de nuestra estrategia de scalping japonés, en TradingView.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_INDICADOR',
    url: 'https://es.tradingview.com/script/stIGX5O9/',
  },
  {
    // XZ TRADERS <> Bandas de Bollinger.
    id: 'bollinger',
    tier: 'socio',
    category: 'indicador',
    title: 'Bandas de Bollinger XZ TRADERS',
    text: 'Las Bandas de Bollinger de XZ TRADERS en tu gráfico de TradingView.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_BOLLINGER',
    url: 'https://es.tradingview.com/script/sotiocT3/',
  },
  {
    // XZ TRADERS <> Fibonacci.
    id: 'fibonacci',
    tier: 'socio',
    category: 'indicador',
    title: 'Fibonacci XZ TRADERS',
    text: 'Los niveles de Fibonacci de XZ TRADERS en tu gráfico de TradingView.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_FIBONACCI',
    url: 'https://es.tradingview.com/script/iMc5lpBV/',
  },
  {
    id: 'oscilador',
    tier: 'socio',
    category: 'indicador',
    title: 'Oscilador XZ TRADERS',
    text: 'RSI, estocástico o MACD en un panel, con divergencias y un resumen de tendencia y momento.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_OSCILADOR',
    url: 'https://es.tradingview.com/script/1eGHEyv3/',
  },
  {
    id: 'soportes-resistencias',
    tier: 'socio',
    category: 'indicador',
    title: 'Soportes y Resistencias XZ TRADERS',
    text: 'Marca en tu gráfico de TradingView los soportes y resistencias clave del precio.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_SOPORTES_RESISTENCIAS',
    url: 'https://es.tradingview.com/script/e7Trtwx5/',
  },
  {
    id: 'volume-profile',
    tier: 'socio',
    category: 'indicador',
    title: 'Volume Profile XZ TRADERS',
    text: 'Perfil de volumen automático con el POC: los precios donde más se ha negociado, para ver soportes y resistencias clave.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_VOLUME_PROFILE',
    url: 'https://es.tradingview.com/script/I8eiwOqZ/',
  },
  {
    id: 'mapa-liquidaciones',
    tier: 'socio',
    category: 'indicador',
    title: 'Mapa de liquidaciones',
    text: 'XZ TRADERS Heatmap: mapa de calor dinámico de las liquidaciones, para ver en tu gráfico las zonas clave del precio.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_MAPA_LIQUIDACIONES',
    url: 'https://es.tradingview.com/script/8Cth9WV5/',
  },
  {
    id: 'senales',
    tier: 'socio',
    category: 'indicador',
    title: 'Señales XZ TRADERS',
    text: 'Señales de compra y venta con stop loss y dos take profit según tu capital y tu riesgo.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_SENALES',
    url: 'https://es.tradingview.com/script/v5SOXPAv/',
  },
  {
    id: 'mentoria',
    tier: 'diamante',
    title: 'Mentoría 1 a 1 con Baezza',
    text: 'Sesiones individuales y contacto directo conmigo.',
    cta: 'Reservar sesión',
    urlEnv: 'URL_MENTORIA',
  },
  {
    id: 'grupo-privado',
    tier: 'elite',
    title: 'Grupo Privado',
    text: 'El grupo privado de XZ TRADERS con Baezza, solo para los socios ÉLITE y superiores.',
    cta: 'Entrar al grupo',
    urlEnv: 'URL_GRUPO_PRIVADO',
    url: 'https://t.me/+juhS3AVbSxtmZGU0',
  },
  {
    id: 'linea-directa',
    tier: 'maestro',
    title: 'WhatsApp de Baezza',
    text: 'Contacto directo con Baezza por WhatsApp para resolver tus dudas de trading.',
    cta: 'Escribir por WhatsApp',
    urlEnv: 'URL_LINEA_DIRECTA',
  },
  {
    id: 'viaje',
    tier: 'leyenda',
    title: 'Viaje con Baezza',
    text: 'Un viaje con Baezza y los socios LEYENDA de XZ TRADERS.',
    cta: 'Reservar plaza',
    urlEnv: 'URL_VIAJE',
  },
];

export const DEFAULT_CONTACT_URL = 'https://t.me/baezza';

export function tierIndex(id) {
  return TIERS.findIndex((t) => t.id === id);
}

// El nivel más alto cuyo mínimo alcanza el volumen.
export function tierForVolume(volume) {
  let tier = TIERS[0];
  for (const t of TIERS) if (volume >= t.min) tier = t;
  return tier;
}

function safeUrl(value) {
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

const round2 = (n) => Math.round(n * 100) / 100;

// Cuánto falta para `target` y cuántas operaciones del ejemplo son.
function remaining(volume, target) {
  const left = round2(Math.max(0, target - volume));
  return { left, trades: Math.ceil(left / EXAMPLE_VOLUME) };
}

/*
 * Tareas de Inicio, de una en una: primero el depósito mínimo, luego operar y
 * subir de nivel. { id, title, text, done,
 * current?, target? } (current/target: para la barra de progreso).
 */
function buildTasks({ pending, locked, depositAmount, lifetime, month, previousMonth, exchange = 'lbank' }) {
  const bingx = exchange === 'bingx';
  const perksOf = (tierId) => BENEFITS.filter((b) => b.tier === tierId && b.category !== 'indicador').map((b) => b.title);
  const tier = (id) => TIERS[tierIndex(id)];
  const fmt = (n) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(n);
  return [
    // Cuenta con un UID que aún no sale como socio de XZ TRADERS.
    ...(pending
      ? [
          {
            id: 'registro',
            title: `Regístrate en ${EXCHANGES[exchange]} con el enlace de XZ TRADERS`,
            text:
              pending === 'not_direct'
                ? `Tu cuenta de ${EXCHANGES[exchange]} está registrada con el enlace de otra persona. Para ser socio, crea tu cuenta con el enlace de XZ TRADERS. Si tienes dudas, escribe a Soporte.`
                : `Aún no vemos tu UID como socio de XZ TRADERS. Si no tienes cuenta, créala con nuestro enlace. Si acabas de registrarte, puede tardar unos minutos: pulsa «Comprobar de nuevo». Si el UID no es el tuyo, escribe a Soporte.`,
            done: false,
          },
        ]
      : []),
    {
      id: 'deposito',
      title: `Deposita ${MIN_DEPOSIT} USDT o USDC en ${EXCHANGES[exchange]}`,
      text: bingx
        ? 'Desbloquea el gráfico y la academia, y con tu primera operación, todos los indicadores. No es un pago: el dinero sigue en tu cuenta.'
        : 'Desbloquea la estrategia, la academia, el grupo VIP y las herramientas de trading, y con tu primera operación, todos los indicadores. No es un pago: el dinero sigue en tu cuenta.',
      done: !locked,
      ...(locked && { current: Number(depositAmount) || 0, target: MIN_DEPOSIT }),
    },
    {
      id: 'operar',
      title: 'Haz tu primera operación de futuros',
      text: 'Desbloquea todos los indicadores XZ TRADERS en TradingView. Cada operación suma a tu nivel.',
      done: lifetime > 0,
    },
    ...['bronce', 'plata'].map((id) => ({
      id,
      title: `Llega a ${tier(id).name}`,
      text: `${fmt(tier(id).min)} USDT de volumen acumulado. ${perksOf(id).length ? `Desbloqueas ${perksOf(id).join(' y ')}.` : id === 'bronce' ? 'Tu primer nivel de socio.' : 'Subes en XZ TRADERS: tu nivel no baja nunca.'}`,
      done: lifetime >= tier(id).min,
      current: lifetime,
      target: tier(id).min,
    })),
  ];
}

/**
 * Lo que ve el socio en su panel. Incluye su volumen exacto (lo pidió el
 * dueño de la web): cualquiera que conozca un UID puede verlo.
 * `session.stats` sale de checkMember (ver member.js).
 */
export function buildProfile({ uid, at, stats, demo = false, master = false }, env, now = Date.now()) {
  const lifetime = Number(stats?.lifetime) || 0;
  const month = Number(stats?.month) || 0;
  const previousMonth = Number(stats?.previousMonth) || 0;
  const tier = tierForVolume(lifetime);
  const index = tierIndex(tier.id);
  const next = TIERS[index + 1] || null;
  const contactUrl = safeUrl(env.CONTACT_URL) || DEFAULT_CONTACT_URL;

  const progress = next ? Math.max(0, Math.min(100, ((lifetime - tier.min) / (next.min - tier.min)) * 100)) : 100;

  // Sin el depósito mínimo, todo bloqueado (sin el dato de LBANK, no se bloquea).
  const locked = depositLocked(stats);
  // UID que aún no sale como socio: 'not_registered' | 'not_direct' (handler.js).
  const pending = typeof stats?.pending === 'string' ? stats.pending : null;
  const exchange = exchangeOf(stats);
  const bingx = exchange === 'bingx';
  const depositAmount = stats?.deposit?.amount ?? null;
  // Primera operación de futuros: cualquier volumen (LBANK o BingX).
  const traded = lifetime > 0;

  const benefits = BENEFITS.map((b) => {
    const from = TIERS[tierIndex(b.tier)];
    const indicator = b.category === 'indicador';
    const reached = tierIndex(b.tier) <= index;
    const lbankOnly = bingx && !indicator;
    // Cuenta master: todo desbloqueado, también lo de los niveles más altos.
    const unlocked = master || (reached && !locked && !lbankOnly && (!indicator || traded || demo));
    const item = {
      id: b.id,
      category: b.category || 'ventaja',
      title: b.title,
      text: b.text,
      tier: { id: from.id, name: from.name, min: from.min },
      unlocked,
    };
    // Socio de BingX: esta ventaja es solo para socios de LBANK.
    if (master) {
      // Sin enlaces: para enseñar la pantalla sin que se vean.
    } else if (lbankOnly) item.lbankOnly = true;
    // Lo que falta de volumen acumulado para el nivel que la desbloquea.
    else if (!reached) Object.assign(item, remaining(lifetime, from.min));
    // Tiene el nivel, pero le falta el depósito mínimo.
    else if (locked) item.needsDeposit = true;
    // Indicadores: con el depósito, le falta su primera operación de futuros.
    else if (!unlocked && indicator) item.needsTrade = true;
    // Cuenta de demostración (src/demo.js): desbloqueada, pero sin enlaces.
    if (master) Object.assign(item, { url: null, hidden: true });
    else if (unlocked && demo) Object.assign(item, { url: null, demo: true });
    else if (unlocked) {
      // Enlace de Netlify (urlEnv) o, si no hay, el de aquí (url).
      const url = safeUrl(env[b.urlEnv]) || (b.url && safeUrl(b.url));
      item.url = url || b.fallbackUrl || contactUrl;
      item.cta = url ? b.cta : b.fallbackCta || 'Escribir a Soporte';
    }
    return item;
  });

  const nextGoal = MONTHLY_GOALS.find((g) => month < g.min) || null;

  return {
    uid,
    ...(demo && { demo: true }),
    ...(pending && { pending }),
    ...(master && { master: true }),
    checkedAt: typeof at === 'number' ? at : null, // última comprobación en LBANK
    since: Number(stats?.since) || null, // registro en LBANK
    deposited: !locked,
    deposit: { ok: !locked, amount: typeof depositAmount === 'number' ? depositAmount : null, min: MIN_DEPOSIT },
    depositGuideUrl: DEPOSIT_GUIDE_URL,
    exchange,
    exchangeName: EXCHANGES[exchange],
    // Premios en USDT, torneo y reto: solo socios de LBANK.
    prizes: !bingx,
    // Cashback diario (src/cashback.js): lo paga LBANK, así que solo socios de LBANK.
    cashback: bingx ? { lbankOnly: true } : buildCashback(stats, now),
    tasks: master ? [] : buildTasks({ pending, locked, depositAmount, lifetime, month, previousMonth, exchange }),
    volume: {
      lifetime,
      month,
      previousMonth,
      week: Number(stats?.week) || 0, // semana en curso (lunes a domingo, UTC+8)
      weekStart: Number(stats?.weekStart) || null,
      monthDays: Array.isArray(stats?.monthDays) ? stats.monthDays : [],
      monthStart: Number(stats?.monthStart) || null,
      complete: stats?.complete !== false,
    },
    tier: { id: tier.id, name: tier.name, min: tier.min },
    // Todos los niveles, con lo que falta para los que aún no tiene.
    tiers: TIERS.map(({ id, name, min }) => ({ id, name, min, reached: lifetime >= min, ...(lifetime < min && remaining(lifetime, min)) })),
    next: next && { id: next.id, name: next.name, min: next.min, ...remaining(lifetime, next.min) },
    progress: round2(progress),
    benefits,
    goals: {
      items: MONTHLY_GOALS.map((g) => ({ ...g, reached: month >= g.min })),
      won: goalForVolume(month)?.prize || 0, // premio del mes hasta ahora
      previous: goalForVolume(previousMonth), // objetivo del mes anterior
      next: nextGoal && { ...nextGoal, ...remaining(month, nextGoal.min) },
    },
    example: { ...EXAMPLE_TRADE, position: EXAMPLE_TRADE.margin * EXAMPLE_TRADE.leverage, volume: EXAMPLE_VOLUME },
    // Reto semanal «7 días» (src/reto.js): las bases y cómo va esta semana (lunes a domingo).
    reto: { ...RETO, semana: Number(stats?.reto?.semana) || null, estados: Array.isArray(stats?.reto?.estados) ? stats.reto.estados : [], hechos: Number(stats?.reto?.hechos) || 0 },
  };
}
