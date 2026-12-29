/* ==========================================================================
   Emails automáticos según la fase de cada socio.

   Una vez al día (netlify/functions/correos-cron.mjs → correos-job.mjs) se
   revisa cada cuenta confirmada con el exchange y se decide su fase:

     uid        su UID aún no sale como socio de XZ TRADERS en el exchange
     deposito   ya es socio, pero no ha hecho el depósito mínimo
     operar     ha depositado, pero aún no ha hecho su primera operación de futuros
     activo     ha operado en los últimos 30 días (no se le escribe)
     inactivo   lleva 30 días o más sin operar

   Cada fase tiene hasta 6 emails (SEQUENCES: días desde que entró en la fase).
   Al cambiar de fase se empieza la serie de la nueva. Al pasar a activo desde
   uid, deposito u operar, un email de «ya tienes todo desbloqueado».
   Nunca más de un email cada 2 días (MIN_GAP_MS), y nada a las cuentas master
   ni a las dadas de baja (enlace en cada email y List-Unsubscribe).
   ========================================================================== */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { layout, siteUrl } from './cuentas.js';
import { EXCHANGES, MIN_DEPOSIT } from './tiers.js';
import { track } from './estadisticas.js';
import { log } from './log.js';

const DAY = 86_400_000;
export const INACTIVE_DAYS = 30;
export const MIN_GAP_MS = 2 * DAY - 3 * 3_600_000; // 2 días (con margen por la hora del cron)
export const RECHECK_MS = 20 * 3_600_000; // cada cuenta, una vez al día
// Más modelos para rescatar socios (lo pidió el dueño el 29-12-2026): 6 por
// fase. Los 3 nuevos de uid, deposito y operar van detrás de los de antes; en
// inactivo, el de despedida («¿Seguimos contando contigo?») pasa al final.
export const SEQUENCES = {
  uid: [1, 3, 7, 12, 20, 30],
  deposito: [1, 4, 10, 15, 22, 35],
  operar: [1, 3, 8, 13, 20, 30],
  inactivo: [0, 7, 14, 21, 30, 45], // desde que cumple 30 días sin operar
};

// ---------- Fase de la cuenta

// result: lo que devuelve la comprobación con el exchange (accountCheck).
export function stageOf(result, now) {
  const stats = result?.stats;
  if (!result?.ok || !stats || stats.pending) return { stage: 'uid' };
  if (stats.master) return { stage: null };
  if (!stats.deposited) return { stage: 'deposito' };
  if (!(stats.lifetime > 0)) return { stage: 'operar' };
  const last = Number(stats.lastTrade);
  if (last && now - last >= INACTIVE_DAYS * DAY) return { stage: 'inactivo', since: last + INACTIVE_DAYS * DAY, days: Math.floor((now - last) / DAY) };
  return { stage: 'activo' };
}

const iso = (ms) => new Date(ms).toISOString();
const ms = (v) => (v ? Date.parse(v) || 0 : 0);

// Qué email toca hoy (o ninguno) y cómo queda la cuenta. Los plazos llevan
// unas horas de margen: el cron no pasa cada día a la misma hora exacta.
const SLACK = 3 * 3_600_000;
const FUNNEL = ['uid', 'deposito', 'operar'];
export function planFor(account, { stage, since, days }, now) {
  const patch = { mail_checked_at: iso(now) };
  if (!stage) return { patch, mail: null };
  const changed = account.mail_stage !== stage;
  let stageAt = ms(account.mail_stage_at);
  let step = Number(account.mail_step) || 0;
  // Fase nueva, o vuelve a estar inactivo tras otra operación: serie desde el principio.
  if (changed || !stageAt || (stage === 'inactivo' && since && since !== stageAt)) {
    stageAt = since || now;
    step = 0;
    Object.assign(patch, { mail_stage: stage, mail_stage_at: iso(stageAt), mail_step: 0 });
    if (changed) Object.assign(patch, { mail_stage_prev: account.mail_stage || null, mail_changed_at: iso(now) });
  }
  if (stage === 'activo') return { patch, mail: changed && FUNNEL.includes(account.mail_stage) ? { stage, step: 0 } : null };
  const sequence = SEQUENCES[stage];
  const due = step < sequence.length && now - stageAt >= sequence[step] * DAY - SLACK && now - ms(account.mail_last_at) >= MIN_GAP_MS;
  return { patch, mail: due ? { stage, step, days } : null };
}

// ---------- Baja

const unsubKey = (env, id) => createHmac('sha256', String(env.SESSION_SECRET || '')).update(`baja:${id}`).digest('base64url');
export const unsubToken = (env, id) => unsubKey(env, id).slice(0, 32);
export function unsubOk(env, id, token) {
  if (!id || typeof token !== 'string' || !env.SESSION_SECRET) return false;
  const a = Buffer.from(unsubToken(env, String(id)));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
const apiUrl = (env) => String(env.API_URL || env.URL || 'https://xztraders-socios.netlify.app').replace(/\/+$/, '');
export const unsubPage = (env, id) => `${siteUrl(env)}/baja/#u=${encodeURIComponent(id)}&t=${unsubToken(env, id)}`;
export const unsubApi = (env, id) => `${apiUrl(env)}/api/baja?u=${encodeURIComponent(id)}&t=${unsubToken(env, id)}`;

// ---------- Textos

const RISK = 'Operar con futuros tiene riesgo: puedes perder dinero. Empieza con poco y opera solo con lo que puedas permitirte perder. Esto no es asesoramiento financiero.';
const DEPOSIT = `${MIN_DEPOSIT} USDT o USDC`;
// En los que hablan del mercado: el riesgo y «no es una recomendación de inversión».
const RISK_MARKET = 'Operar con futuros tiene riesgo: puedes perder dinero. Opera solo con lo que puedas permitirte perder. No es una recomendación de inversión.';
// Operar más barato: el cashback es solo de LBANK (lo paga LBANK). En BingX, «futuros fáciles y transparentes».
const cheaper = (ex) =>
  ex === 'LBANK'
    ? 'Operas más barato: con el cashback de XZ TRADERS recuperas el 10 % de la comisión de tus futuros en LBANK, cada día.'
    : 'Futuros fáciles y transparentes en BingX, con los indicadores y las herramientas de XZ TRADERS.';
// El ranking semanal es solo de LBANK; el rango de trader, de los dos.
const rankLine = (ex) => (ex === 'LBANK' ? 'Tu rango de trader y el ranking semanal.' : 'Tu rango de trader, de Hierro a Leyenda.');
const inside = (ex) => ['La estrategia Scalping Japonés, paso a paso.', 'La academia de XZ TRADERS, desde cero.', 'El grupo VIP con señales y el mercado de cada día.', 'Los indicadores XZ TRADERS para TradingView.', 'Herramientas en directo: liquidaciones, ballenas, ciclo de Bitcoin, noticias y calendario.', rankLine(ex)];

// Cada email: asunto, preheader, título, párrafos, lista, botón y enlace (ruta de la web).
export function mailContent(stage, step, { ex, days = INACTIVE_DAYS }) {
  const T = {
    uid: [
      {
        subject: 'Te falta un paso para entrar en XZ TRADERS',
        preheader: `Tu cuenta de ${ex} tiene que estar creada con el enlace de XZ TRADERS.`,
        title: 'Tu cuenta está casi lista',
        intro: [`Ya tienes tu cuenta en XZ TRADERS, pero todavía no vemos tu UID como socio en ${ex}. Para desbloquear el área de socios, tu cuenta de ${ex} tiene que estar creada con el enlace de XZ TRADERS.`],
        points: [`¿Aún no tienes cuenta en ${ex}? Créala con nuestro enlace desde tu panel.`, '¿Ya la tienes? Revisa que el UID que pusiste es el correcto: lo puedes cambiar en el panel.', 'Después pulsa «Comprobar de nuevo» y listo.'],
        button: 'Ir a mi panel',
        path: '/socios/',
      },
      {
        subject: '¿Te ayudamos con tu UID?',
        preheader: 'Es el paso en el que más gente se atasca. Lo resolvemos contigo.',
        title: '¿Te ayudamos con tu UID?',
        intro: [`El UID es el número de usuario de tu perfil en ${ex}. Es lo único que necesitamos para comprobar que eres socio de XZ TRADERS: nunca te pediremos tu contraseña ni tus claves.`, 'Si te has equivocado al escribirlo, cámbialo en tu panel con «Cambiar mi UID». Y si tienes cualquier duda, escríbenos a Soporte y lo revisamos contigo.'],
        button: 'Revisar mi UID',
        path: '/socios/',
      },
      {
        subject: 'Esto es lo que te espera dentro',
        preheader: 'Estrategia, academia, grupo VIP, herramientas e indicadores para TradingView.',
        title: 'Esto es lo que te espera dentro',
        intro: [`Cuando tu cuenta de ${ex} esté vinculada a XZ TRADERS, se abre el área de socios:`],
        points: ['La estrategia Scalping Japonés, paso a paso.', 'La academia de XZ TRADERS.', 'El grupo VIP con señales.', 'Herramientas de mercado: liquidaciones, ciclo de Bitcoin, ballenas y noticias.', 'Los indicadores XZ TRADERS para TradingView.'],
        button: 'Activar mi cuenta',
        path: '/socios/',
      },
      {
        subject: 'Tu UID, arreglado en 1 minuto',
        preheader: `Así encuentras el número correcto en ${ex}.`,
        title: 'Arréglalo en 1 minuto',
        intro: [`Tu cuenta sigue bloqueada porque no encontramos tu UID como socio de XZ TRADERS en ${ex}. Casi siempre es un número mal copiado.`],
        points: [`Abre ${ex} y entra en tu perfil.`, 'Copia el UID (tu número de usuario).', 'Pégalo en tu panel con «Cambiar mi UID».', `¿Tu cuenta de ${ex} no es de nuestro enlace? Crea una nueva con él: son 2 minutos.`],
        button: 'Arreglar mi UID',
        path: '/socios/#tareas',
      },
      {
        subject: 'Lo que te estás perdiendo',
        preheader: 'Tu área de socios está lista. Solo falta tu UID.',
        title: 'Todo esto te espera',
        intro: ['Cada día que tu cuenta sigue sin activar, te pierdes el mercado con nuestras herramientas:'],
        points: inside(ex),
        foot: cheaper(ex),
        button: 'Activar mi cuenta ahora',
        path: '/socios/#tareas',
      },
      {
        subject: 'Última llamada: activa tu cuenta',
        preheader: 'Es el último email que te mandamos sobre esto.',
        title: 'Última llamada',
        intro: [`Es el último aviso sobre tu UID. Tu área de socios de XZ TRADERS sigue esperándote: solo tienes que vincular tu cuenta de ${ex}.`, '¿Te has atascado? Escríbenos a Soporte y lo resolvemos contigo hoy.'],
        button: 'Activar mi cuenta',
        path: '/socios/#tareas',
      },
    ],
    deposito: [
      {
        subject: `Ya eres socio de XZ TRADERS en ${ex}`,
        preheader: `Con tu depósito de ${DEPOSIT} se abre la estrategia, la academia y el grupo VIP.`,
        title: 'Ya eres socio: ahora desbloquéalo todo',
        intro: [`Tu cuenta de ${ex} ya está vinculada a XZ TRADERS. El siguiente paso es un depósito de ${DEPOSIT} en ${ex}, y con él desbloqueas:`],
        points: ['La estrategia Scalping Japonés.', 'La academia de XZ TRADERS.', 'El grupo VIP con señales.', 'Las herramientas de trading del área de socios.'],
        foot: 'No es un pago: el dinero sigue en tu cuenta de ' + ex + ' y es tuyo.',
        button: 'Ver qué desbloqueo',
        path: '/socios/',
      },
      {
        subject: 'La academia y el grupo VIP te esperan',
        preheader: `Un depósito de ${DEPOSIT} en ${ex} y entras.`,
        title: 'La academia y el grupo VIP te esperan',
        intro: ['En la academia tienes las clases para entender la estrategia desde cero, y en el grupo VIP compartimos las señales y el día a día del mercado.', `Para entrar solo falta tu depósito de ${DEPOSIT} en ${ex}. En cuanto lo hagas, se desbloquea solo en tu panel.`],
        foot: `No es un pago: el dinero sigue en tu cuenta de ${ex}.`,
        button: 'Ir a mi panel',
        path: '/socios/',
      },
      {
        subject: 'Tu acceso a XZ TRADERS sigue a medias',
        preheader: 'Te queda un paso para entrar a la estrategia, la academia y el grupo VIP.',
        title: 'Te queda un paso',
        intro: [`Tu cuenta está lista, pero la estrategia, la academia y el grupo VIP siguen bloqueados hasta tu depósito de ${DEPOSIT} en ${ex}.`, '¿Tienes alguna duda sobre cómo depositar? Escríbenos a Soporte y te ayudamos.'],
        foot: `No es un pago: el dinero sigue en tu cuenta de ${ex}.`,
        button: 'Completar mi acceso',
        path: '/socios/',
      },
      {
        subject: 'La forma más fácil de depositar',
        preheader: `Envía ${DEPOSIT} desde otro exchange. En minutos está.`,
        title: 'Deposita en 4 pasos',
        intro: ['Lo más fácil es enviar USDT o USDC desde otro exchange:'],
        points: [`En ${ex}, pulsa «Depositar», elige USDT o USDC y copia tu dirección.`, 'En tu otro exchange, pulsa «Retirar» y pega esa dirección.', 'Elige la misma red en los dos.', `Envía ${MIN_DEPOSIT} o un poco más: el envío tiene comisión.`],
        foot: `No es un pago: el dinero sigue en tu cuenta de ${ex} y es tuyo.`,
        button: 'Ver la guía en mi panel',
        path: '/socios/#tareas',
      },
      {
        subject: 'El mercado no espera',
        preheader: 'Mientras tu acceso sigue bloqueado, el mercado se mueve cada día.',
        title: 'El mercado se mueve cada día',
        intro: ['Cripto no cierra: hay movimientos cada día, y sin tus herramientas los ves tarde. Con tu depósito se abre todo:'],
        points: [cheaper(ex), 'Las señales del grupo VIP.', 'Liquidaciones y ballenas en directo.', 'La estrategia Scalping Japonés y la academia.'],
        foot: `No es un pago: el dinero sigue en tu cuenta de ${ex}.`,
        note: RISK_MARKET,
        button: 'Desbloquear mi acceso',
        path: '/socios/',
      },
      {
        subject: 'Último aviso: tu acceso sigue a medias',
        preheader: 'Es el último email que te mandamos sobre tu depósito.',
        title: 'Último aviso',
        intro: [`Es el último email sobre tu depósito. Con ${DEPOSIT} en ${ex} desbloqueas la estrategia, la academia, el grupo VIP y las herramientas.`, '¿Algo te frena? Escríbenos a Soporte: te ayudamos paso a paso.'],
        foot: `No es un pago: el dinero sigue en tu cuenta de ${ex}.`,
        button: 'Completar mi acceso',
        path: '/socios/',
      },
    ],
    operar: [
      {
        subject: 'Depósito listo: te queda una operación',
        preheader: 'Con tu primera operación de futuros se desbloquean todos los indicadores.',
        title: 'Te queda una operación',
        intro: [`Ya tienes la estrategia, la academia y el grupo VIP. Con tu primera operación de futuros en ${ex} se desbloquean también todos los indicadores XZ TRADERS para TradingView:`],
        points: ['Indicador JAPONÉS.', 'Bandas de Bollinger, Fibonacci, Oscilador, Soportes y Resistencias y Volume Profile XZ TRADERS.', 'Mapa de liquidaciones y Señales XZ TRADERS.'],
        note: RISK,
        button: 'Ver mis indicadores',
        path: '/socios/indicadores/',
      },
      {
        subject: 'Tu primera operación, con la estrategia',
        preheader: 'Repasa el Scalping Japonés antes de abrir tu primera operación.',
        title: 'Tu primera operación, con la estrategia',
        intro: ['Antes de abrir tu primera operación de futuros, repasa la estrategia Scalping Japonés en tu panel: cuándo entrar, dónde poner el stop y cuándo salir.', 'Empieza con poco. Lo importante de la primera operación es seguir el plan, no el tamaño.'],
        note: RISK,
        button: 'Repasar la estrategia',
        path: '/socios/estrategia/',
      },
      {
        subject: 'Tus indicadores siguen bloqueados',
        preheader: `Se desbloquean con tu primera operación de futuros en ${ex}.`,
        title: 'Tus indicadores siguen bloqueados',
        intro: [`Los indicadores XZ TRADERS para TradingView se desbloquean con tu primera operación de futuros en ${ex}. En cuanto la hagas, aparecen en tu panel.`, '¿Te has quedado atascado en algún paso? Escríbenos a Soporte.'],
        note: RISK,
        button: 'Ir a mis indicadores',
        path: '/socios/indicadores/',
      },
      {
        subject: 'Tu primera operación en 5 pasos',
        preheader: 'Primero pasa tus USDT de Spot a Futuros. Después, a operar.',
        title: 'Tu primera operación en 5 pasos',
        intro: ['Sin dudas, paso a paso:'],
        points: [`En ${ex}, ve a «Activos» y pulsa «Transferir».`, 'De «Spot» a «Futuros»: pon tus USDT y confirma.', 'Entra en «Futuros» y elige BTC/USDT.', 'Apalancamiento bajo (1x o 2x) e importe pequeño.', 'Pulsa Long (sube) o Short (baja). Luego, «Cerrar».'],
        foot: 'Vale cualquier operación, aunque sea pequeña: tus indicadores se desbloquean solos.',
        note: RISK_MARKET,
        button: 'Ver la guía',
        path: '/socios/',
      },
      {
        subject: 'Opera más barato desde la primera',
        preheader: 'Tu depósito ya está. Ahora, opera con ventaja.',
        title: 'Opera con ventaja',
        intro: ['Ya tienes el depósito: estás a una operación de tenerlo todo.'],
        points: [cheaper(ex), 'Todos los indicadores XZ TRADERS para TradingView.', rankLine(ex), 'Las señales del grupo VIP.'],
        note: RISK_MARKET,
        button: 'Hacer mi primera operación',
        path: '/socios/',
      },
      {
        subject: 'Último paso para tenerlo todo',
        preheader: 'Es el último email que te mandamos sobre tu primera operación.',
        title: 'Te queda un paso',
        intro: [`Es el último aviso: tu depósito está en ${ex}, pero tus indicadores siguen bloqueados hasta tu primera operación de futuros.`, '¿Te da respeto empezar? Escríbenos a Soporte y lo vemos contigo.'],
        note: RISK_MARKET,
        button: 'Desbloquear mis indicadores',
        path: '/socios/indicadores/',
      },
    ],
    inactivo: [
      {
        subject: 'Hace tiempo que no operas',
        preheader: 'Tu acceso a XZ TRADERS sigue activo. Mira cómo está el mercado hoy.',
        title: `Hace ${days} días que no operas`,
        intro: ['Tu acceso a XZ TRADERS sigue activo. Si quieres volver, empieza por ver cómo está el mercado hoy en tu panel: noticias, ciclo de Bitcoin y las liquidaciones en directo.'],
        note: RISK,
        button: 'Ver el mercado hoy',
        path: '/socios/',
      },
      {
        subject: 'Vuelve con la estrategia',
        preheader: 'Repasa el Scalping Japonés y la academia antes de volver a operar.',
        title: 'Vuelve con la estrategia',
        intro: ['Si llevas un tiempo sin operar, lo mejor es volver con el plan claro. Repasa la estrategia Scalping Japonés y la academia en tu panel, y vuelve con operaciones pequeñas.', 'En el grupo VIP seguimos compartiendo el mercado cada día.'],
        note: RISK,
        button: 'Repasar la estrategia',
        path: '/socios/estrategia/',
      },
      {
        subject: 'El mercado se ha movido sin ti',
        preheader: 'Mira qué ha pasado mientras no estabas.',
        title: 'Mientras no estabas',
        intro: [`Llevas ${days} días sin operar y el mercado no ha parado. En tu panel lo tienes todo para ponerte al día en 5 minutos:`],
        points: ['Liquidaciones y ballenas en directo.', 'Noticias y calendario económico.', 'El ciclo de Bitcoin.', 'Las señales del grupo VIP.'],
        note: RISK_MARKET,
        button: 'Ponerme al día',
        path: '/socios/',
      },
      {
        subject: 'Vuelve operando más barato',
        preheader: 'Tus ventajas de socio siguen activas.',
        title: 'Tus ventajas siguen aquí',
        intro: ['Tu acceso de socio sigue activo. Si vuelves a operar, lo haces con ventaja:'],
        points: [cheaper(ex), 'Todos tus indicadores XZ TRADERS.', 'La estrategia Scalping Japonés.'],
        note: RISK_MARKET,
        button: 'Volver a operar',
        path: '/socios/',
      },
      {
        subject: 'Tu rango de trader te espera',
        preheader: ex === 'LBANK' ? 'Cada operación suma a tu rango y al ranking semanal.' : 'Cada operación suma a tu rango de trader.',
        title: 'Sube de rango',
        intro: [ex === 'LBANK' ? 'Cada operación de futuros suma a tu rango de trader (de Hierro a Leyenda) y te mete en el ranking semanal de los socios.' : 'Cada operación de futuros suma a tu rango de trader, de Hierro a Leyenda.', `Llevas ${days} días sin sumar. Mira dónde estás y cuánto te falta para el siguiente.`],
        note: RISK_MARKET,
        button: 'Ver mi rango',
        path: ex === 'LBANK' ? '/socios/ranking/' : '/socios/',
      },
      {
        subject: '¿Seguimos contando contigo?',
        preheader: 'Tu área de socios de XZ TRADERS sigue ahí cuando quieras volver.',
        title: '¿Seguimos contando contigo?',
        intro: [`Hace ${days} días que no operas. Tu área de socios sigue ahí: la estrategia, la academia, el grupo VIP y los indicadores.`, 'Si hay algo que podamos mejorar, escríbenos a Soporte: leemos todos los mensajes. Y si prefieres no recibir más emails como este, puedes darte de baja abajo.'],
        button: 'Entrar a mi panel',
        path: '/socios/',
      },
    ],
    activo: [
      {
        subject: 'Ya tienes todo desbloqueado en XZ TRADERS',
        preheader: 'Estrategia, academia, grupo VIP e indicadores: todo listo en tu panel.',
        title: 'Ya tienes todo desbloqueado',
        intro: ['Enhorabuena: ya tienes la estrategia, la academia, el grupo VIP y todos los indicadores XZ TRADERS para TradingView.', 'Entra a tu panel para añadir los indicadores a TradingView y sigue tu volumen y tu nivel de socio.'],
        note: RISK,
        button: 'Ir a mi panel',
        path: '/socios/',
      },
    ],
  };
  return T[stage]?.[step] || null;
}

export function lifecycleEmail(env, account, mail) {
  const ex = EXCHANGES[account.exchange] || 'LBANK';
  const c = mailContent(mail.stage, mail.step, { ex, days: mail.days });
  if (!c) return null;
  const unsubscribe = unsubPage(env, account.id);
  return {
    subject: c.subject,
    headers: { 'List-Unsubscribe': `<${unsubApi(env, account.id)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    ...layout(env, {
      kicker: 'XZ TRADERS',
      preheader: c.preheader,
      title: c.title,
      intro: c.intro,
      points: c.points || [],
      button: c.button,
      link: `${siteUrl(env)}${c.path}`,
      foot: c.foot || '',
      note: c.note || '',
      unsubscribe,
    }),
  };
}

// ---------- Correos de prueba (administración)

// Lo pidió el dueño el 29-12-2026: ver cada modelo en su bandeja. Los 12
// nuevos (por defecto) o los 24, con el texto de LBANK o de BingX. El asunto
// lleva «[Prueba]», la fase y el número. La baja apunta a una cuenta que no
// existe («prueba»): no da de baja a nadie.
const STAGE_NAMES = { uid: 'UID erróneo', deposito: 'Sin depósito', operar: 'Sin 1.ª operación', inactivo: 'No opera' };
const NEW_STEPS = { uid: [3, 4, 5], deposito: [3, 4, 5], operar: [3, 4, 5], inactivo: [2, 3, 4] };
export function sampleEmails(env, { todos = false, exchange = 'lbank' } = {}) {
  const account = { id: 'prueba', exchange: exchange === 'bingx' ? 'bingx' : 'lbank' };
  const out = [];
  for (const [stage, seq] of Object.entries(SEQUENCES)) {
    for (let step = 0; step < seq.length; step++) {
      if (!todos && !NEW_STEPS[stage].includes(step)) continue;
      const mail = lifecycleEmail(env, account, { stage, step, days: 45 });
      out.push({ ...mail, subject: `[Prueba] ${STAGE_NAMES[stage]} ${step + 1}/${seq.length} · día ${seq[step]} · ${mail.subject}` });
    }
  }
  return out;
}

// ---------- Tarea diaria

// check(account): la comprobación con el exchange (src/handler.js, mailCheck).
// Para el límite de LBANK (5 llamadas cada 10 s), una cuenta cada pauseMs; si
// el tiempo se acaba, las que faltan van primero al día siguiente.
export async function runMailJob({ env, accounts, mailer, check, stats = null, now = () => Date.now(), budgetMs = 12 * 60_000, pauseMs = 6_000, sleep = (t) => new Promise((r) => setTimeout(r, t)), dryRun = false }) {
  const out = { checked: 0, sent: {}, skipped: 0, errors: 0, changes: {}, dryRun };
  if (env.CORREOS_OFF) {
    log('aviso', 'correos_apagado', { motivo: 'CORREOS_OFF' });
    return { ...out, off: true };
  }
  const start = now();
  log('info', 'correos_inicio', {});
  const list = await accounts.forMail();
  let streak = 0; // fallos seguidos del exchange
  for (const account of list) {
    if (now() - start > budgetMs) {
      out.pending = list.length - out.checked - out.skipped;
      break;
    }
    if (now() - ms(account.mail_checked_at) < RECHECK_MS) {
      out.skipped++;
      continue;
    }
    let result;
    try {
      const c = await check(account);
      if (c.error) throw new Error(`código ${c.error.status}`);
      result = c.result;
    } catch (err) {
      log('error', 'correos_sin_comprobar', { cuenta: account.id, exchange: account.exchange, error: err.message });
      out.errors++;
      if (++streak >= 5) {
        log('error', 'correos_cortado', { motivo: '5 cuentas seguidas sin respuesta del exchange' });
        break; // el exchange no responde: mañana otra vez
      }
      continue;
    }
    out.checked++;
    streak = 0;
    const t = now();
    const { patch, mail } = planFor(account, stageOf(result, t), t);
    if (patch.mail_stage && account.mail_stage) {
      const k = `${account.mail_stage}>${patch.mail_stage}`;
      out.changes[k] = (out.changes[k] || 0) + 1;
    }
    if (mail) {
      const email = lifecycleEmail(env, account, mail);
      if (email) {
        try {
          if (!dryRun) await mailer({ to: account.email, ...email });
          patch.mail_last_at = new Date(t).toISOString();
          patch.mail_step = mail.step + 1;
          const k = `${mail.stage}-${mail.step + 1}`;
          out.sent[k] = (out.sent[k] || 0) + 1;
        } catch (err) {
          out.failed = (out.failed || 0) + 1;
          log('error', 'correos_envio_fallo', { cuenta: account.id, email: `${mail.stage}-${mail.step + 1}`, error: err.message });
        }
      }
    }
    if (!dryRun) await accounts.update(account.id, patch);
    await sleep(pauseMs);
  }
  const values = { 'correos:pasadas': 1, 'correos:revisadas': out.checked, 'correos:errores': out.errors, 'correos:pendientes': out.pending || 0 };
  for (const [k, n] of Object.entries(out.sent)) {
    values['emails:auto'] = (values['emails:auto'] || 0) + n;
    values[`emails:auto:${k}`] = n;
  }
  if (out.failed) values['errores:resend'] = out.failed;
  for (const [k, n] of Object.entries(out.changes)) values[`fase:${k}`] = n;
  if (!dryRun) await track(stats, values, now());
  log(out.errors || out.failed ? 'aviso' : 'info', 'correos_fin', { ...out, segundos: Math.round((now() - start) / 1000) });
  return out;
}

// Clave de la función de fondo (la lanza solo el cron).
export const mailJobKey = (env) => createHmac('sha256', String(env.SESSION_SECRET || '')).update('correos-job').digest('base64url');
