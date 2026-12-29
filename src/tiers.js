/* ==========================================================================
   Nivel de socio (TIERS): por el volumen de futuros ACUMULADO desde el
   registro en LBANK. No baja nunca. Algunas ventajas (BENEFITS) van por
   nivel; los indicadores, no: son de todos los que han depositado y han
   hecho su primera operación de futuros.
   Si cambias un nivel aquí, cámbialo también en index.html y
   panel/index.html: los tests avisan si no coinciden.
   ========================================================================== */

import { buildCashback } from './cashback.js';

// De menor a mayor. `min`: volumen acumulado mínimo en USDT.
export const TIERS = [
  { id: 'socio', name: 'Hierro', min: 0 },
  { id: 'bronce', name: 'Bronce', min: 100_000 },
  { id: 'plata', name: 'Plata', min: 1_000_000 },
  { id: 'oro', name: 'Oro', min: 2_500_000 },
  { id: 'esmeralda', name: 'Esmeralda', min: 10_000_000 },
  { id: 'platino', name: 'Platino', min: 50_000_000 },
  { id: 'diamante', name: 'Diamante', min: 100_000_000 },
  { id: 'elite', name: 'Élite', min: 250_000_000 },
  { id: 'maestro', name: 'Maestro', min: 500_000_000 },
  { id: 'leyenda', name: 'Leyenda', min: 1_000_000_000 },
];

// Guía oficial de LBANK para depositar (se enseña a quien aún no ha depositado).
export const DEPOSIT_GUIDE_URL = 'https://www.lbank.com/es/support/articles/34194005185305';

// Depósito mínimo en LBANK para desbloquear el área de socios (ver
// depositStatus en member.js). Sin él, todo sale bloqueado y sin enlaces.
export const MIN_DEPOSIT = 100; // USDT o USDC

// ¿Bloqueado por no llegar al depósito mínimo? Sin dato (null) no se bloquea.
// Las sesiones antiguas solo tienen `deposited`.
// Exchanges: los socios de LBANK lo tienen todo; los de BingX, solo los
// indicadores. El cashback y el resto de ventajas son solo de LBANK.
export const EXCHANGES = { lbank: 'LBANK', bingx: 'BingX' };
export const exchangeOf = (stats) => (stats?.exchange === 'bingx' ? 'bingx' : 'lbank');

export function depositLocked(stats) {
  if (stats?.pending) return true; // UID aún sin comprobar como socio
  if (stats?.deposit) return stats.deposit.ok === false;
  return stats?.deposited === false;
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
    text: 'El indicador de nuestra estrategia de scalping.',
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
    text: 'Detecta extremos y rupturas de volatilidad.',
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
    text: 'Los niveles clave, marcados solos.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_FIBONACCI',
    url: 'https://es.tradingview.com/script/iMc5lpBV/',
  },
  {
    id: 'oscilador',
    tier: 'socio',
    category: 'indicador',
    title: 'Oscilador XZ TRADERS',
    text: 'RSI, estocástico o MACD, con divergencias.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_OSCILADOR',
    url: 'https://es.tradingview.com/script/1eGHEyv3/',
  },
  {
    id: 'soportes-resistencias',
    tier: 'socio',
    category: 'indicador',
    title: 'Soportes y Resistencias XZ TRADERS',
    text: 'Los niveles donde el precio reacciona.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_SOPORTES_RESISTENCIAS',
    url: 'https://es.tradingview.com/script/e7Trtwx5/',
  },
  {
    id: 'volume-profile',
    tier: 'socio',
    category: 'indicador',
    title: 'Volume Profile XZ TRADERS',
    text: 'Dónde se negocia más: el POC y sus zonas clave.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_VOLUME_PROFILE',
    url: 'https://es.tradingview.com/script/I8eiwOqZ/',
  },
  {
    id: 'mapa-liquidaciones',
    tier: 'socio',
    category: 'indicador',
    title: 'Mapa de liquidaciones',
    text: 'Las zonas de liquidación, en tu gráfico.',
    cta: 'Abrir en TradingView',
    urlEnv: 'URL_MAPA_LIQUIDACIONES',
    url: 'https://es.tradingview.com/script/8Cth9WV5/',
  },
  {
    id: 'senales',
    tier: 'socio',
    category: 'indicador',
    title: 'Señales XZ TRADERS',
    text: 'Entradas con stop loss y dos take profit, a tu riesgo.',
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

/* Rango de trader (Ranking, /socios/ranking/): el mismo nivel de TIERS
   partido en divisiones, de la V (la más baja) a la I, como en los juegos
   competitivos. Por el volumen de futuros acumulado de siempre. Maestro y
   Leyenda no tienen divisiones. Sin volumen nunca: sin rango (null).
   `RANK_DIVISIONS[tier]`: volumen mínimo de V, IV, III, II e I. */
export const RANK_NAMES = { socio: 'Hierro', bronce: 'Bronce', plata: 'Plata', oro: 'Oro', esmeralda: 'Esmeralda', platino: 'Platino', diamante: 'Diamante', elite: 'Élite', maestro: 'Maestro', leyenda: 'Leyenda' };
export const RANK_DIVISIONS = {
  socio: [0, 20_000, 40_000, 60_000, 80_000],
  bronce: [100_000, 250_000, 400_000, 600_000, 800_000],
  plata: [1_000_000, 1_300_000, 1_600_000, 1_900_000, 2_200_000],
  oro: [2_500_000, 4_000_000, 5_500_000, 7_000_000, 8_500_000],
  esmeralda: [10_000_000, 18_000_000, 26_000_000, 34_000_000, 42_000_000],
  platino: [50_000_000, 60_000_000, 70_000_000, 80_000_000, 90_000_000],
  diamante: [100_000_000, 130_000_000, 160_000_000, 190_000_000, 220_000_000],
  elite: [250_000_000, 300_000_000, 350_000_000, 400_000_000, 450_000_000],
  maestro: [500_000_000],
  leyenda: [1_000_000_000],
};
const ROMAN = ['V', 'IV', 'III', 'II', 'I'];

// Todos los rangos, de menor a mayor: [{ id, nombre, desde }].
export const RANKS = TIERS.flatMap((t) =>
  RANK_DIVISIONS[t.id].map((min, i, all) => ({ id: t.id, nombre: all.length > 1 ? `${RANK_NAMES[t.id]} ${ROMAN[i]}` : RANK_NAMES[t.id], desde: min }))
);

// Lo que ve el socio de su propio rango: { nivel, nombre, siguiente:
// { nombre, faltan } | null } o null sin volumen. Panel, Mi perfil y Ranking.
export function publicRank(volume) {
  const r = rankForVolume(volume);
  if (!r) return null;
  const v = Number(volume);
  return { nivel: r.id, nombre: r.nombre, siguiente: r.siguiente ? { nombre: r.siguiente.nombre, faltan: Math.max(0, Math.round((r.siguiente.desde - v) * 100) / 100) } : null };
}

// { id, nombre, siguiente: { nombre, desde } | null } o null sin volumen.
export function rankForVolume(volume) {
  const v = Number(volume);
  if (!Number.isFinite(v) || v <= 0) return null;
  let i = 0;
  while (i + 1 < RANKS.length && v >= RANKS[i + 1].desde) i += 1;
  const next = RANKS[i + 1];
  return { id: RANKS[i].id, nombre: RANKS[i].nombre, siguiente: next ? { nombre: next.nombre, desde: next.desde } : null };
}

function safeUrl(value) {
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch { // sin log: enlace no válido, se descarta (no es un fallo)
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
                ? `Tu cuenta de ${EXCHANGES[exchange]} es de otro enlace. Créala con el de XZ TRADERS para ser socio. ¿Dudas? Escribe a Soporte.`
                : `Aún no te vemos como socio. Crea tu cuenta con nuestro enlace o, si ya la tienes, pulsa «Comprobar de nuevo».`,
            done: false,
          },
        ]
      : []),
    {
      id: 'deposito',
      title: `Deposita ${MIN_DEPOSIT} USDT o USDC en ${EXCHANGES[exchange]}`,
      text: bingx
        ? 'Desbloquea el gráfico y la academia. No es un pago: el dinero sigue en tu cuenta.'
        : 'Desbloquea todo XZ TRADERS. No es un pago: el dinero sigue en tu cuenta.',
      done: !locked,
      ...(locked && { current: Number(depositAmount) || 0, target: MIN_DEPOSIT }),
    },
    {
      id: 'operar',
      title: 'Haz tu primera operación de futuros',
      text: 'Desbloquea todos los indicadores. Cada operación sube tu nivel.',
      done: lifetime > 0,
    },
    ...['bronce', 'plata'].map((id) => ({
      id,
      title: `Llega a ${tier(id).name}`,
      text: `${fmt(tier(id).min)} USDT de volumen. ${perksOf(id).length ? `Desbloqueas ${perksOf(id).join(' y ')}.` : id === 'bronce' ? 'Tu primer nivel de socio.' : 'Y tu nivel no baja nunca.'}`,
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
  // Rango de trader (Hierro V … Leyenda) por el mismo volumen acumulado.
  const rango = publicRank(lifetime);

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
    rango,
    // Todos los niveles, con lo que falta para los que aún no tiene.
    tiers: TIERS.map(({ id, name, min }) => ({ id, name, min, reached: lifetime >= min, ...(lifetime < min && remaining(lifetime, min)) })),
    next: next && { id: next.id, name: next.name, min: next.min, ...remaining(lifetime, next.min) },
    progress: round2(progress),
    benefits,
    example: { ...EXAMPLE_TRADE, position: EXAMPLE_TRADE.margin * EXAMPLE_TRADE.leverage, volume: EXAMPLE_VOLUME },
  };
}
