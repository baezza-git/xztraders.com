/* ==========================================================================
   XZ TRADERS · Área de socios
   ========================================================================== */

/*
 * ENLACES DEL SITIO
 * Cambia aquí tus enlaces y se actualizan en toda la página.
 * Los enlaces de las ventajas NO van aquí: los da la API solo a quien las
 * tiene desbloqueadas (variables URL_* en Netlify).
 */
const LINKS = {
  lbank: 'https://www.lbank.com/ref/XZTRADERS', // Enlace de referido de LBANK
  contact: 'https://t.me/baezza', // Telegram de Soporte, para dudas o problemas al entrar
  trade: 'https://www.lbank.com/futures/btcusdt', // Botón «Operar en LBANK» del panel (futuros)
  'lbank-home': 'https://www.lbank.com/', // Botón «Abrir LBANK» del aviso de depósito
  join: 'https://xztraders.com/', // Para hacerse socio (registro + depósito): web principal
  bingx: 'https://bingxdao.com/partner/baezza/', // Registro en BingX con el enlace de XZ TRADERS
  'bingx-trade': 'https://bingx.com/es-es/perpetual/BTC-USDT/', // «Operar en BingX» (socios de BingX)
  'bingx-home': 'https://bingx.com/',
};

// API de socios en Netlify (netlify/functions/api.mjs). Si cambias el
// dominio, cámbialo también en connect-src de la CSP de index.html y
// panel/index.html.
const API_BASE = 'https://xztraders-socios.netlify.app';
const API = {
  login: `${API_BASE}/api/login`,
  baja: `${API_BASE}/api/baja`,
  visita: `${API_BASE}/api/visita`,
  registro: `${API_BASE}/api/registro`,
  verificar: `${API_BASE}/api/verificar`,
  reenviar: `${API_BASE}/api/reenviar`,
  olvido: `${API_BASE}/api/olvido`,
  restablecer: `${API_BASE}/api/restablecer`,
  cambiarUid: `${API_BASE}/api/cambiar-uid`,
  perfil: `${API_BASE}/api/perfil`,
  me: `${API_BASE}/api/me`,
  mapa: `${API_BASE}/api/mercado/mapa`,
  scalping: `${API_BASE}/api/mercado/scalping`,
  velas: `${API_BASE}/api/mercado/velas`,
  directo: `${API_BASE}/api/directo`,
  ranking: `${API_BASE}/api/ranking`,
  rankingFoto: `${API_BASE}/api/ranking/foto`,
  intradia: `${API_BASE}/api/mercado/intradia`,
  academia: `${API_BASE}/api/academia`,
  noticias: `${API_BASE}/api/mercado/noticias`,
  calendario: `${API_BASE}/api/mercado/calendario`,
  ballenas: `${API_BASE}/api/mercado/ballenas`,
  ciclo: `${API_BASE}/api/mercado/ciclo`,
  cashback: `${API_BASE}/api/cashback`,
  error: `${API_BASE}/api/error`,
};

// Fallos que la web captura (catch): logWeb('dónde', err) los manda también
// al registro («web_error», tipo «capturado»). No manda los fallos de red ni
// las respuestas de la API con código (no_deposit, unavailable…): esos ya los
// registra el servidor o los ve la vigilancia. Todo catch de la web llama a
// logWeb o explica con «sin log:» por qué no (test/logs-y-pruebas.test.js).
let logWeb = () => {};

// Errores de JavaScript de la web: se mandan al servidor (/api/error →
// registro «web_error» y contador «errores:web» del informe y la revisión
// diaria). Solo la página, el mensaje y el archivo/línea; nada del socio.
// Como mucho 5 por página y sin repetir. No los de extensiones del navegador.
(() => {
  if (typeof window === 'undefined' || !navigator.sendBeacon || navigator.webdriver) return;
  const seen = new Set();
  const report = (m, s, l, t) => {
    const msg = String(m || '').slice(0, 200);
    if (!msg || msg === 'Script error.' || seen.size >= 5 || seen.has(msg)) return;
    if (s && !String(s).startsWith(location.origin)) return;
    seen.add(msg);
    try {
      navigator.sendBeacon(API.error, JSON.stringify({ p: location.pathname, m: msg, s: s || '', l: Number.isInteger(l) ? l : null, t }));
    } catch { /* sin log: es el propio envío de errores */ }
  };
  logWeb = (donde, err) => {
    if (!err || err.name === 'AbortError' || (err.name === 'TypeError' && /fetch|network|load/i.test(err.message))) return;
    const m = String(err.message ?? err);
    if (/^[a-z_]+$/.test(m)) return; // código de la API: lo registra el servidor
    report(`${donde}: ${m}`, location.href, null, 'capturado');
  };
  window.addEventListener('error', (e) => {
    if (e.target && e.target !== window) return; // imágenes o scripts que no cargan
    report(e.message, e.filename, e.lineno, 'error');
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    // Fallos de red (sin conexión, API caída): ya los ve el servidor o el socio.
    if (r && (r.name === 'AbortError' || r.name === 'TypeError' && /fetch|network|load/i.test(r.message))) return;
    // La animación al cambiar de página, que el navegador se salta (p. ej. si
    // cambia el tamaño de la pantalla en el móvil): la página carga igual.
    if (/^Transition was (aborted|skipped)/.test(r?.message)) return;
    report(r?.message || String(r), r?.stack?.match(/https?:\/\/[^\s)]+/)?.[0]?.replace(/:\d+:\d+$/, '') || location.href, null, 'promesa');
  });
})();

// App web: estado de la instalación (lo usan initInstall y el menú «Más»).
let installEvent = null;
const IS_APP = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const INSTALL_HIDE_KEY = 'xz_app_oculta';
const canInstall = () => !IS_APP && (Boolean(installEvent) || IS_IOS);
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installEvent = event;
  refreshInstall();
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  refreshInstall();
});

const PHONE_D = 'M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM12 7v7m-3-3 3 3 3-3M10.5 18.5h3';
const SHARE_D = 'M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1';
const ADD_D = 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 8v8M8 12h8';

let uidFormSeq = 0; // ids de los formularios del UID (uidForm)

// La sesión es un token firmado por la API. Se guarda en este navegador
// hasta que caduca (12 h) o el socio pulsa «Salir».
const TOKEN_KEY = 'xz_socio';
const session = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch { // sin log: almacenamiento del navegador (privado o lleno)
      return null;
    }
  },
  set(token) {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  },
  clear() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem('xz_cb_estado'); // estado de la solicitud de cashback (CB_STATE_KEY)
      localStorage.removeItem('xz_perfil'); // alias y foto del perfil (PROFILE_KEY)
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    dataCache.clear();
  },
};

/*
 * Navegación instantánea en el área de socios: copias de los datos en este
 * navegador (sessionStorage, se borran al cerrar la pestaña o al salir).
 * - El panel (/api/me) sale del token, así que se guarda junto a él: con el
 *   mismo token, las páginas lo pintan al momento sin esperar a la API.
 * - Los datos de mercado (noticias, ciclo, ballenas, academia) se
 *   guardan unos minutos (apiJson).
 */
// Con la versión de main.js (?v=): al publicar, la copia vieja deja de valer
// y el panel se pide de nuevo con los textos nuevos.
const CACHE_PREFIX = `xzc:${(() => {
  try {
    return new URL(document.currentScript.src).searchParams.get('v') || '';
  } catch { // sin log: sin versión en la URL del script; no es un fallo
    return '';
  }
})()}:`;
const dataCache = {
  get(key, maxAgeMs) {
    try {
      const v = JSON.parse(sessionStorage.getItem(CACHE_PREFIX + key));
      if (v && Date.now() - v.at < maxAgeMs) return v;
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    return null;
  },
  set(key, value) {
    try {
      sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ...value, at: Date.now() }));
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  },
  clear() {
    try {
      Object.keys(sessionStorage).filter((k) => k.startsWith(CACHE_PREFIX)).forEach((k) => sessionStorage.removeItem(k));
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  },
};

const PROFILE_MAX_AGE = 12 * 3_600_000; // lo que dura la sesión
function cachedProfile() {
  const token = session.get();
  const v = token && dataCache.get('me', PROFILE_MAX_AGE);
  return v && v.token === token ? v.profile : null;
}
// Guarda el token y, si viene, el panel que va con él.
function saveSession(token, profile) {
  session.set(token);
  if (profile) dataCache.set('me', { token, profile });
  paintVerify(); // ¿ya verificado? (el aviso de arriba, al lado de YouTube)
  // Ya es socio: el registro guiado (/empezar/) no hace falta recordarlo.
  try {
    localStorage.removeItem('xz_alta');
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
}

// GET a la API de socios con copia de unos minutos (solo respuestas ok).
async function apiJson(url, maxAgeMs) {
  const hit = maxAgeMs && dataCache.get(`api:${url}`, maxAgeMs);
  if (hit) return hit.body;
  // Si Netlify corta por exceso de peticiones (429, sin CORS: el fetch falla) o
  // la API no responde, se reintenta dos veces (a los 2 y a los 5 segundos).
  for (const wait of [2000, 5000, 0]) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${session.get()}` } });
      if (wait && (res.status === 429 || res.status >= 500)) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (maxAgeMs && body?.ok) dataCache.set(`api:${url}`, { body });
      return body;
    } catch (err) {
      if (!wait) throw err;
      await new Promise((ok) => setTimeout(ok, wait));
    }
  }
}

/*
 * MENSAJES AL ENTRAR
 * `actions` añade botones que usan los enlaces de arriba.
 */
const LOGIN_MESSAGES = {
  invalid_uid: {
    title: 'Revisa tu UID',
    text: 'Cópialo tal cual de tu perfil: el de LBANK empieza por LBA (por ejemplo, LBA32323) y el de BingX son solo números.',
  },
  not_registered: {
    title: 'Aún no eres socio de XZ TRADERS',
    text: 'Esta cuenta no está registrada con el enlace de XZ TRADERS. Regístrate en LBANK con nuestro enlace, deposita 100 USDT o USDC y vuelve a crear tu cuenta con tu UID. Si acabas de registrarte, espera unos 10 minutos.',
    actions: [{ label: 'Registrarme en LBANK', link: 'lbank', primary: true }],
  },
  not_direct: {
    title: 'Tu cuenta no se creó directamente con el enlace de XZ TRADERS',
    text: 'Está registrada con el enlace de otra persona del equipo. Para ser socio, crea tu cuenta con el enlace de XZ TRADERS. Si tienes dudas, escribe a Soporte.',
    actions: [{ label: 'Registrarme en LBANK', link: 'lbank', primary: true }],
  },
  bingx_pending: {
    title: 'El acceso con BingX llega muy pronto',
    text: 'Estamos conectando BingX para comprobar las cuentas. Si ya te registraste con el enlace de XZ TRADERS y depositaste, guarda tu UID: en unos días podrás crear tu cuenta con él.',
  },
  rate_limited: {
    title: 'Demasiados intentos',
    text: 'Por seguridad, espera unos 10 minutos y vuelve a probar.',
  },
  too_many_uids: {
    title: 'Has probado demasiados UID hoy',
    text: 'Por seguridad, desde una misma conexión solo se pueden probar 10 UID distintos al día que no sean de socios. Revisa que el UID sea el tuyo (está en tu perfil del exchange) y vuelve a probar mañana o desde otra conexión, por ejemplo con los datos del móvil.',
  },
  busy: {
    title: 'Hay mucha gente entrando ahora',
    text: 'Espera un minuto y vuelve a probar.',
  },
  unavailable: {
    title: 'No hemos podido comprobarlo ahora',
    text: 'Inténtalo de nuevo en unos minutos.',
  },
  // Cuentas de socio (email y contraseña).
  bad_credentials: {
    title: 'Email o contraseña incorrectos',
    text: 'Revisa los dos. Si no recuerdas la contraseña, pulsa «¿Has olvidado tu contraseña?». Si aún no tienes cuenta, créala en «Crear cuenta».',
  },
  email_invalid: {
    title: 'Revisa tu email',
    text: 'Escríbelo completo, por ejemplo nombre@gmail.com.',
  },
  password_short: {
    title: 'Contraseña demasiado corta',
    text: 'Usa al menos 8 caracteres.',
  },
  password_long: {
    title: 'Contraseña demasiado larga',
    text: 'Usa como mucho 128 caracteres.',
  },
  email_taken: {
    title: 'Ya hay una cuenta con este email',
    text: 'Entra con tu contraseña en «Entrar». Si no la recuerdas, pulsa «¿Has olvidado tu contraseña?».',
  },
  uid_taken: {
    title: 'Este UID ya tiene una cuenta',
    text: 'Ya hay una cuenta de socio confirmada con este UID. Entra con su email; si no es tuya, escribe a Soporte.',
  },
  token_invalid: {
    title: 'El enlace ha caducado o ya se usó',
    text: 'Pide otro: para activar la cuenta, intenta entrar y te ofrecemos reenviarlo; para la contraseña, pulsa «¿Has olvidado tu contraseña?».',
  },
  registro_requerido: {
    title: 'Ahora se entra con email y contraseña',
    text: 'Crea tu cuenta una sola vez en «Crear cuenta», con tu UID, tu email y una contraseña.',
  },
};

// Icono de cada ventaja en el panel (ids de src/tiers.js).
const PERK_ICONS = {
  'grupo-vip': 'i-shield',
  indicador: 'i-indicator',
  bollinger: 'i-analysis',
  fibonacci: 'i-indicator',
  'soportes-resistencias': 'i-indicator',
  oscilador: 'i-analysis',
  senales: 'i-indicator',
  mentoria: 'i-sparkles',
  'linea-directa': 'i-chat',
  'grupo-privado': 'i-shield',
  viaje: 'i-sparkles',
  'mapa-liquidaciones': 'i-indicator',
  'volume-profile': 'i-indicator',
};

// useGrouping 'always': en español, 5.822 y no 5822.
const formatNumber = (n) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(n);
const formatUsdt = (n) => `${formatNumber(n)} USDT`;
// 1.500 → 1,5K; 2.000.000 → 2M (eje del gráfico).
const formatCompact = (n) => {
  const f = (v) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(v);
  if (n >= 1e6) return `${f(n / 1e6)}M`;
  if (n >= 1e3) return `${f(n / 1e3)}K`;
  return f(n);
};
const trades = (n) => `${formatNumber(n)} ${n === 1 ? 'operación' : 'operaciones'}`;

function applyLinks() {
  document.querySelectorAll('[data-link]').forEach((el) => {
    const url = LINKS[el.dataset.link];
    if (!url) return; // Sin enlace: el botón se queda apuntando a su sección.
    // Socios de BingX: «Operar en LBANK» pasa a «Operar en BingX».
    if (IS_BINGX && el.dataset.link === 'trade') {
      el.childNodes.forEach((n) => {
        if (n.nodeType === Node.TEXT_NODE) n.textContent = n.textContent.replace('LBANK', 'BingX');
      });
    }
    el.href = url;
    if (el.dataset.link === 'join') return; // xztraders.com, en la misma pestaña
    el.target = '_blank';
    el.rel = 'noopener';
  });
}

// «Operar en LBANK» en el móvil: abre la app de LBANK en futuros si está
// instalada y, si no, la web (LINKS.trade). La ruta es la que usa la propia
// web de LBANK para abrir su app (lbank://lbk.app/future/futuresPage), y el
// esquema lbank://lbk.app está en el manifiesto de su app de Android.
const LBANK_APP = {
  url: 'lbank://lbk.app/future/futuresPage?instrumentID=btcusdt',
  android: 'com.superchain.lbankgoogle',
};

function mobileOs() {
  const ua = navigator.userAgent || '';
  if (/lbank/i.test(ua)) return null; // Ya dentro de la app de LBANK
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return null;
}

function openTradeApp(os) {
  if (os === 'android') {
    // Android abre la app y, si no está instalada, el navegador va solo a la web.
    const path = LBANK_APP.url.replace(/^lbank:\/\//, '');
    window.location.href = `intent://${path}#Intent;scheme=lbank;package=${LBANK_APP.android};S.browser_fallback_url=${encodeURIComponent(LINKS.trade)};end`;
    return;
  }
  // iPhone: si la app se abre, la página pasa a segundo plano y no hacemos
  // nada más; si sigue a la vista pasados unos segundos, no está instalada.
  const timer = setTimeout(() => {
    if (!document.hidden) window.location.href = LINKS.trade;
  }, 2500);
  const cancel = () => {
    if (document.hidden) clearTimeout(timer);
  };
  document.addEventListener('visibilitychange', cancel, { once: true });
  window.addEventListener('pagehide', () => clearTimeout(timer), { once: true });
  window.location.href = LBANK_APP.url;
}

function initTradeLinks() {
  if (IS_BINGX) return;
  const os = mobileOs();
  if (!os) return;
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || a.href !== LINKS.trade) return;
    e.preventDefault();
    openTradeApp(os);
  });
}

function initNav() {
  const nav = document.getElementById('nav');
  const mobileCta = document.getElementById('mobile-cta');
  const hero = document.querySelector('.hero');
  if (!nav || !mobileCta || !hero) return;
  // Se oculta donde ya hay botones grandes: los 3 pasos (#empezar) y el cierre.
  const targets = document.querySelectorAll('.access-sec, .cta-final, #empezar');
  const visible = new Set();

  const update = () => {
    const y = window.scrollY;
    nav.classList.toggle('is-scrolled', y > 24);
    const pastHero = y > hero.offsetHeight * 0.75;
    mobileCta.classList.toggle('is-visible', pastHero && visible.size === 0);
  };

  // Ocultar la barra fija cuando el acceso o el CTA final ya están en pantalla.
  if ('IntersectionObserver' in window && targets.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      });
      update();
    });
    targets.forEach((el) => io.observe(el));
  }

  window.addEventListener('scroll', update, { passive: true });
  update();
}

function initReveal() {
  const items = document.querySelectorAll('.reveal');

  if (!('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  // Escalonar elementos hermanos (tarjetas en una misma fila).
  items.forEach((el) => {
    const siblings = [...el.parentElement.children].filter((c) => c.classList.contains('reveal'));
    const index = siblings.indexOf(el);
    if (siblings.length > 1) el.style.setProperty('--delay', `${Math.min(index, 5) * 0.07}s`);
  });

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        io.unobserve(entry.target);
      });
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
  );

  items.forEach((el) => io.observe(el));
}

// Tarjeta de socio del hero: se inclina siguiendo el cursor y, en reposo, se balancea sola.
function initVipCard() {
  const scene = document.getElementById('vip-card');
  if (!scene) return;
  const zone = scene.closest('.hero, .dash-hero') || scene;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v) => Math.max(-1, Math.min(1, v));

  // Posición de la "luz" de -1 a 1 en cada eje.
  const pos = { x: -0.45, y: -0.3 };
  const target = { ...pos };
  let pointer = false;
  let visible = true;
  let raf = 0;
  let idle;

  const apply = () => {
    const { x, y } = pos;
    const set = (name, value) => scene.style.setProperty(name, value);
    set('--rx', `${(-y * 10).toFixed(2)}deg`);
    set('--ry', `${(x * 13).toFixed(2)}deg`);
    set('--lx', `${(50 + x * 45).toFixed(1)}%`);
    set('--ly', `${(30 + y * 30).toFixed(1)}%`);
    set('--edge', (220 + x * 80 + y * 30).toFixed(1));
    set('--sx', `${(x * 55).toFixed(1)}%`);
    set('--so', (0.35 + Math.abs(x) * 0.55).toFixed(2));
    set('--ex', `${(-x * 1.4).toFixed(2)}px`);
    set('--ey', `${(-y * 1.4).toFixed(2)}px`);
    set('--tx', `${(x * 4).toFixed(1)}px`);
    set('--ty', `${(y * 3).toFixed(1)}px`);
    set('--shx', `${(-x * 18).toFixed(1)}px`);
    set('--shy', `${(24 - y * 10).toFixed(1)}px`);
  };

  if (reduce) {
    apply();
    return;
  }

  const tick = (t) => {
    if (!pointer) {
      target.x = Math.sin(t / 2600) * 0.6;
      target.y = Math.cos(t / 3400) * 0.4;
    }
    pos.x += (target.x - pos.x) * 0.08;
    pos.y += (target.y - pos.y) * 0.08;
    apply();
    raf = visible ? requestAnimationFrame(tick) : 0;
  };

  zone.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = scene.getBoundingClientRect();
    target.x = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2));
    target.y = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2));
    pointer = true;
    clearTimeout(idle);
    idle = setTimeout(() => (pointer = false), 1600);
  });
  zone.addEventListener('pointerleave', () => (pointer = false));

  // Solo se anima mientras está en pantalla.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(tick);
    }).observe(scene);
  }
  raf = requestAnimationFrame(tick);
}

function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const setText = (selector, text) => document.querySelectorAll(selector).forEach((n) => (n.textContent = text));
// Volumen con «USDT» aparte, más pequeño (en móvil caben las cifras en una línea).
function setVol(selector, n) {
  const paint = (node, value) => {
    const text = formatVol(value);
    const num = text.replace(/\s*USDT$/, '');
    node.textContent = num;
    if (num !== text) node.append(' ', el('small', 'kpi__unit', 'USDT'));
  };
  document.querySelectorAll(selector).forEach((node) => countUp(node, n, paint));
}

// Cifras que suben de 0 a su valor la primera vez que se pintan en la página
// (0,8 s). Las actualizaciones de después ya no se animan.
const counted = new WeakSet();
const REDUCE_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function countUp(node, n, paint) {
  if (counted.has(node) || REDUCE_MOTION || !(n > 0)) {
    counted.add(node);
    node.xzCount = null;
    return paint(node, n);
  }
  counted.add(node);
  const whole = Number.isInteger(n);
  const t0 = performance.now();
  const step = (now) => {
    if (node.xzCount !== step) return; // llegó un valor nuevo
    const k = Math.min(1, (now - t0) / 800);
    const v = n * (1 - (1 - k) ** 3);
    paint(node, k === 1 ? n : whole ? Math.round(v) : v);
    if (k < 1) requestAnimationFrame(step);
  };
  node.xzCount = step;
  paint(node, 0);
  requestAnimationFrame(step);
}

function isSafeUrl(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch { // sin log: enlace no válido: se rechaza, no es un fallo
    return false;
  }
}

function linkButton(label, href, primary) {
  const a = el('a', `btn ${primary ? '' : 'btn--ghost '}btn--sm`, label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.append(icon('i-arrow'));
  return a;
}

const PANEL_URL = '/socios/';
const IS_BINGX = sessionExchange() === 'bingx';
const EXCHANGE_NAME = IS_BINGX ? 'BingX' : 'LBANK';
const TRADE_LABEL = `Operar en ${EXCHANGE_NAME}`;
if (IS_BINGX) {
  LINKS.trade = LINKS['bingx-trade'];
  LINKS['lbank-home'] = LINKS['bingx-home'];
}

function loginErrorBox(code, exchange = 'lbank', { support = true } = {}) {
  let msg = LOGIN_MESSAGES[code] || LOGIN_MESSAGES.unavailable;
  // Con BingX, los avisos de registro hablan de BingX y llevan a su enlace.
  if (exchange === 'bingx' && msg.actions?.some((a) => a.link === 'lbank')) {
    msg = { ...msg, text: msg.text.replaceAll('LBANK', 'BingX'), actions: msg.actions.map((a) => (a.link === 'lbank' ? { ...a, label: 'Registrarme en BingX', link: 'bingx' } : a)) };
  }
  const box = el('div', 'notice notice--error');
  const body = el('div');
  body.append(el('strong', '', msg.title), el('p', '', support ? `${msg.text} Si tienes algún problema, habla con Soporte por Telegram.` : msg.text));
  // Con el botón de Soporte (salvo en los avisos sencillos), además de los propios del mensaje.
  const buttons = [...(msg.actions || []), ...(support ? [{ label: 'Hablar con Soporte por Telegram', link: 'contact' }] : [])]
    .filter((a) => LINKS[a.link])
    .map((a) => {
      const button = linkButton(a.label, LINKS[a.link], a.primary);
      // xztraders.com se abre en la misma pestaña: es el siguiente paso.
      if (a.link === 'join') ['target', 'rel'].forEach((attr) => button.removeAttribute(attr));
      return button;
    });
  if (buttons.length) {
    const actions = el('div', 'notice__actions');
    actions.append(...buttons);
    body.append(actions);
  }
  box.append(icon('i-alert'), body);
  return box;
}

// POST /api/login. Devuelve { ok, token, profile } o { ok: false, code }.
// refresh: actualización en segundo plano; lleva la sesión abierta para que la
// API la cuente aparte y deje sitio en LBANK a quien entra.
async function requestLogin(uid, { refresh = false, exchange = sessionExchange() } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = refresh ? session.get() : null;
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const response = await fetch(API.login, {
      method: 'POST',
      headers,
      body: JSON.stringify(exchange === 'bingx' ? { uid, exchange } : { uid }),
    });
    if (response.status === 429) return { ok: false, code: 'rate_limited' };
    return await response.json().catch(() => ({ ok: false, code: 'unavailable' }));
  } catch (err) {
    logWeb('api', err);
    return { ok: false, code: 'unavailable' };
  }
}

// Menú del área de socios: pestañas en la barra de arriba (escritorio) y
// barra fija abajo (móvil y tableta). Solo en las páginas de socio, que sin
// sesión llevan a la portada (member-guard.js).
// Menú de socio: Inicio, Indicadores y Bonos. En la barra del móvil,
// en el centro, el botón para operar en LBANK (en escritorio va arriba a la
// derecha). El mismo nombre en escritorio y en móvil.

/* Bonos de LBANK (/socios/beneficios/). Cada uno con su fin (`hasta`, hora de
   LBANK en UTC, de la página de la promoción): la web lo quita sola cuando
   termina y dice los días que quedan. Mientras haya alguno, «HOT» en el menú.
   Cifras y premios tal cual los da LBANK (nada inventado). Revisados el
   30-12-2026 (los pidió el dueño). Para añadir uno: otro objeto aquí. */
const BONOS = [
  {
    id: 'navidad',
    title: 'Aventura de Navidad',
    big: '250.000\u00a0$',
    bigNote: 'a repartir',
    text: [['Tira los dados y gana '], ['PENGU, XRP, USDT', true], [' o bonus de futuros. Consigues tiradas cada día por tu '], ['volumen de spot y de futuros', true], ['. Si te registras ahora y pasas 100 USDT a futuros, 2 tiradas de regalo.']],
    href: 'https://www.lbank.com/s/vFktKDn',
    hasta: '2027-01-12T09:59:59Z',
  },
  {
    id: 'anyo-nuevo',
    title: 'Sorteo de Año Nuevo 2027',
    big: '27.000\u00a0$',
    bigNote: 'a repartir',
    text: [['Gana tiradas al verificar tu cuenta, al depositar 100 USDT con tu primera operación y por tu '], ['volumen de futuros', true], ['. Puedes ganar hasta '], ['2027 USDT', true], [', un MacBook, un iPhone o bonus de futuros.']],
    href: 'https://www.lbank.com/s/vFku4Wd',
    hasta: '2027-01-05T15:59:59Z',
  },
  {
    id: 'earn',
    title: 'Carnaval de Earn',
    big: '12\u00a0%\u00a0APR',
    bigNote: 'en USDT',
    text: [['Pon tus USDT a '], ['plazo fijo de 5 días', true], [' y gana hasta un 12 % al año (BTC y ETH, hasta un 10 %). Según LBANK, con el capital protegido.']],
    href: 'https://www.lbank.com/s/vFkucml',
    hasta: '2027-01-30T15:59:59Z',
  },
];
const DAY_MS_WEB = 86_400_000;
// Los que siguen en marcha (los terminados no salen), el que acaba antes primero.
function activeBonos(now = Date.now(), list = BONOS) {
  return list.filter((b) => Date.parse(b.hasta) > now).sort((a, b) => Date.parse(a.hasta) - Date.parse(b.hasta));
}
// «Último día», «Queda 1 día» o «Quedan N días» (días empezados).
function bonoDaysLeft(hasta, now = Date.now()) {
  const ms = Date.parse(hasta) - now;
  if (ms <= DAY_MS_WEB) return 'Último día';
  const days = Math.ceil(ms / DAY_MS_WEB);
  return days === 1 ? 'Queda 1 día' : `Quedan ${days} días`;
}
// «Hasta el 12 de enero» (día de Madrid).
function bonoUntil(hasta) {
  return `Hasta el ${new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long' }).format(new Date(hasta))}`;
}

function initBonos() {
  const box = document.querySelector('[data-bonos]');
  if (!box) return;
  try {
    paintBonos(box);
  } catch (err) {
    logWeb('bonos', err);
    box.replaceChildren(el('p', 'offers__empty', 'No se pudieron cargar los bonos. Recarga la página.'));
  }
}

function paintBonos(box) {
  const now = Date.now();
  const list = activeBonos(now);
  if (!list.length) {
    const empty = el('div', 'offers__empty');
    empty.append(el('strong', '', 'Ahora no hay bonos.'), el('span', '', 'Cuando LBANK saque uno nuevo, lo verás aquí.'));
    box.replaceChildren(empty);
    return;
  }
  box.replaceChildren(
    ...list.map((b, i) => {
      const card = el('article', `offer${i === 0 ? ' offer--hot' : ''}`);
      card.dataset.bono = b.id;
      const top = el('div', 'offer__top');
      const chips = el('span', 'offer__chips');
      const left = bonoDaysLeft(b.hasta, now);
      chips.append(el('span', `chip ${left === 'Último día' ? 'chip--hot' : 'chip--violet'}`, left), el('span', 'chip', bonoUntil(b.hasta)));
      const big = el('span', 'offer__big', b.big);
      big.append(el('small', '', b.bigNote));
      top.append(chips, big);
      const text = el('p', 'offer__text');
      for (const [t, strong] of b.text) text.append(strong ? el('strong', '', t) : document.createTextNode(t));
      const go = el('a', 'btn', 'Participar ');
      go.href = b.href;
      go.target = '_blank';
      go.rel = 'noopener';
      go.append(icon('i-arrow-up'));
      card.append(top, el('h2', 'offer__title', b.title), text, go);
      return card;
    })
  );
}

const MEMBER_TABS = [
  { page: 'panel', href: '/socios/', label: 'Inicio', icon: 'i-grid' },
  // Ranking semanal de volumen de futuros en LBANK (src/ranking.js): para todos los socios.
  { page: 'ranking', href: '/socios/ranking/', label: 'Ranking', icon: 'i-trophy', hot: true },
  // Scalping Japonés (antes «Mi Estrategia»): el tutorial de la estrategia (YouTube) y el Indicador Japonés.
  { page: 'estrategia', href: '/socios/estrategia/', label: 'Scalping Japonés', short: 'Japonés', icon: 'i-target' },
  { page: 'indicadores', href: '/socios/indicadores/', label: 'Indicadores', short: 'Indicad.', icon: 'i-indicator' },
  // Cashback diario (src/cashback.js): solo socios de LBANK, con la solicitud
  // aprobada a mano (src/solicitudes.js). Va destacado arriba del menú (cashbackLink).
  { page: 'cashback', href: '/socios/cashback/', label: 'Cashback', icon: 'i-cashback' },
  { trade: true, label: 'Operar', icon: 'i-arrow-up' },
  { page: 'tradingview', href: '/socios/tradingview/', label: 'Scalping 1MIN', short: 'Scalping 1MIN', icon: 'i-tv' },
  { page: 'intradia', href: '/socios/intradia/', label: 'Intradía 1H', short: 'Intradía 1H', icon: 'i-rocket' },
  { page: 'volumen', href: '/socios/volumen/', label: 'Volume Profile', short: 'Vol. Profile', icon: 'i-vprofile' },
  { page: 'fibonacci', href: '/socios/fibonacci/', label: 'Fibonacci', icon: 'i-fib' },
  { page: 'ema', href: '/socios/ema/', label: 'EMA 200', icon: 'i-ema' },
  { page: 'ballenas', href: '/socios/ballenas/', label: 'Ballenas', icon: 'i-whale' },
  { page: 'liquidaciones', href: '/socios/liquidaciones/', label: 'Liquidaciones', short: 'Liquidac.', icon: 'i-analysis' },
  { page: 'calendario', href: '/socios/calendario/', label: 'Calendario', short: 'Calend.', icon: 'i-calendar' },
  { page: 'noticias', href: '/socios/noticias/', label: 'Noticias', icon: 'i-news' },
  { page: 'ciclo', href: '/socios/ciclo/', label: 'Ciclo BTC', icon: 'i-cycle' },
  { page: 'academia', href: '/socios/academia/', label: 'Academia', icon: 'i-video' },
  { page: 'notificaciones', href: '/socios/notificaciones/', label: 'Señales', icon: 'i-bell' },
  // Bonos: «HOT» mientras haya alguno en marcha (BONOS).
  { page: 'beneficios', href: '/socios/beneficios/', label: 'Bonos', icon: 'i-sparkles', hot: activeBonos().length > 0 },
  // Exchanges partner: LBANK y BingX (initExchangesPage marca el del socio).
  { page: 'exchanges', href: '/socios/exchanges/', label: 'Exchanges', icon: 'i-shield' },
  // Mi perfil (alias, foto y contraseña): fuera de las pestañas; se llega desde el
  // socio de abajo del menú lateral, la foto de arriba y el menú «Más».
  { page: 'perfil', href: '/socios/perfil/', label: 'Mi perfil', icon: 'i-user', off: true },
];
const MEMBER_PAGES = MEMBER_TABS.filter((tab) => tab.page).map((tab) => tab.page);

function logout(rejected = false) {
  // Sesión antigua (solo con el UID): la API ya no la acepta; lleva a crear la cuenta.
  const old = sessionData();
  const oldSession = Boolean(old && !old.acc && !old.demo);
  session.clear();
  try {
    sessionStorage.removeItem(UID_VISIBLE_KEY);
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  window.location.assign(rejected && oldSession ? '/acceso/?motivo=registro' : '/');
}

// Menú de escritorio: el aspecto completo (texto del logo e iconos) si cabe;
// si no, quita por orden el texto del logo y los iconos. El UID de arriba se
// queda siempre; solo se quita si aun así no cabe.
const NAV_STEPS = ['nav--no-brand', 'nav--compact', 'nav--no-uid'];

function fitMemberNav() {
  const nav = document.querySelector('.nav');
  const inner = nav?.querySelector('.nav__inner');
  if (!inner || !nav.querySelector('.tabs')) return;
  nav.classList.remove(...NAV_STEPS);
  for (const step of NAV_STEPS) {
    if (inner.scrollWidth <= inner.clientWidth) break;
    nav.classList.add(step);
  }
}

// Escritorio: menú lateral por grupos, como un terminal; arriba, el título de la
// página. En móvil y tableta sigue la barra de abajo.
const SIDE_GROUPS = [
  // Academia justo debajo de Scalping Japonés.
  ['General', ['panel', 'ranking', 'estrategia', 'academia', 'indicadores']],
  // Operar: los gráficos con nuestros indicadores (1 minuto y 1 hora).
  ['Operar', ['tradingview', 'intradia']],
  // Ganar: los bonos de LBANK.
  ['Ganar', ['beneficios', 'exchanges']],
  // EMA 200 y Ballenas fuera del menú (sus páginas siguen existiendo).
  // «Herramientas» (antes «Mercado»; lo pidió el dueño el 30-12-2026): plegable.
  ['Herramientas', ['volumen', 'fibonacci', 'liquidaciones', 'noticias', 'calendario', 'ciclo'], { fold: true }],
];
// Grupo plegable: cerrado de entrada (el menú cabe mejor), abierto si estás en
// una de sus páginas; lo que elija el socio se recuerda en este navegador.
const SIDE_FOLD_KEY = 'xz_menu_herramientas';
function sideFoldOpen(pages, page) {
  if (pages.includes(page)) return true;
  try {
    return localStorage.getItem(SIDE_FOLD_KEY) === '1';
  } catch { // sin log: almacenamiento del navegador (privado o lleno): cerrado
    return false;
  }
}
// Hora del pago del cashback en España: LBANK paga a las 10:02 de China
// (02:02 UTC, todo el año), que son las 3:02 en invierno y las 4:02 en
// verano. Sin constantes de fuera: se usa también al cargar (PAGE_META).
function cbPayClock(now = Date.now()) {
  const t = Math.floor(now / 86_400_000) * 86_400_000 + 122 * 60_000; // hoy a las 02:02 UTC
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: 'numeric', minute: '2-digit' }).format(t);
}
// Los textos fijos con la hora del pago (<span data-cb-hora>3:02</span>).
function fillPayClock(root = document) {
  const clock = cbPayClock();
  root.querySelectorAll('[data-cb-hora]').forEach((n) => (n.textContent = clock));
}

const PAGE_META = {
  panel: ['Inicio', 'Tu nivel y tu actividad de trading'],
  perfil: ['Mi perfil', 'Tu alias, tu foto y tu contraseña'],
  ranking: ['Ranking', 'Los que más mueven en futuros de LBANK esta semana'],
  estrategia: ['Scalping Japonés', 'El tutorial de la estrategia y el Indicador Japonés para TradingView'],
  indicadores: ['Indicadores', 'Tus indicadores para TradingView'],
  cashback: ['Cashback', `El 10 % de la comisión de cada operación, pagado cada día a las ${cbPayClock()}`],
  beneficios: ['Bonos', 'Promociones de LBANK para los socios'],
  exchanges: ['Exchanges', 'LBANK y BingX, los exchanges partner de XZ TRADERS'],
  tradingview: ['Scalping 1MIN', 'El indicador XZ Scalping en 1 minuto y el gráfico de TradingView'],
  intradia: ['Intradía 1H', 'El indicador XZ TRADERS Señales en 1 hora y el gráfico de TradingView'],
  liquidaciones: ['Liquidaciones', 'Las liquidaciones de futuros del mercado, en directo'],
  ema: ['EMA 200', 'La EMA de 200 en dorado: la tendencia de un vistazo'],
  fibonacci: ['Fibonacci', 'El Fibonacci XZ TRADERS, dentro del gráfico'],
  volumen: ['Volume Profile', 'El perfil de volumen anclado, en un gráfico de TradingView'],
  ballenas: ['Ballenas', 'Lo que hacen las ballenas de BTC, en directo'],
  ciclo: ['Ciclo de Bitcoin', 'Fases, suelos, techos y fechas, con los ciclos desde 2011'],
  noticias: ['Noticias', 'Los titulares que mueven el mercado, al momento'],
  calendario: ['Calendario económico', 'Las noticias de EE. UU. de importancia alta de la semana'],
  academia: ['Academia', 'Aprende a operar, a tu ritmo'],
  notificaciones: ['Grupo Privado', 'Date de alta en el bot con tu UID'],
};
const TIER_NAMES = { socio: 'Hierro', bronce: 'Bronce', plata: 'Plata', oro: 'Oro', esmeralda: 'Esmeralda', platino: 'Platino', diamante: 'Diamante', elite: 'Élite', maestro: 'Maestro', leyenda: 'Leyenda' };
// Lo que sale debajo de tu nombre en el menú: tu rango (Plata III), que el
// servidor guarda en la sesión; en sesiones antiguas, el nivel sin división.
function myRankName() {
  const st = sessionData()?.stats;
  if (typeof st?.rango === 'string' && st.rango.length <= 20) return st.rango;
  if (!(Number(st?.lifetime) > 0)) return 'Sin rango';
  return TIER_NAMES[st?.tierId] || 'Socio';
}
// Para entrar al grupo VIP son los mismos pasos que para las señales: esta página.
const VIP_PAGE = '/socios/notificaciones/';

// Botón a una página de la web (en la misma pestaña).
function pageButton(label, href, primary) {
  const a = el('a', `btn ${primary ? '' : 'btn--ghost '}btn--sm`, label);
  a.href = href;
  a.append(icon('i-arrow'));
  return a;
}

function sideLink(href, label, iconId, { current = false, external = false, hot = false, soon = false, locked = false, extra = '' } = {}) {
  const a = el('a', `side__link${extra ? ` ${extra}` : ''}`);
  a.href = href;
  if (external) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  if (current) a.setAttribute('aria-current', 'page');
  a.append(icon(iconId), el('span', '', label));
  if (current) a.append(el('span', 'xz-pill'));
  if (hot) a.append(el('span', 'side__hot', 'HOT'));
  if (soon) a.append(el('span', 'side__hot side__soon', 'PRONTO'));
  if (locked) {
    a.classList.add('is-locked');
    const lock = icon('i-lock');
    lock.setAttribute('class', 'side__lock');
    a.append(lock);
  }
  return a;
}

// Cashback, destacado en verde arriba del todo del menú (escritorio y «Más» en móvil).
function cashbackLink(page, cls) {
  const tab = MEMBER_TABS.find((t) => t.page === 'cashback');
  const a = el('a', cls);
  a.href = tab.href;
  if (page === 'cashback') a.setAttribute('aria-current', 'page');
  const ico = el('span', `${cls}-icon`);
  ico.append(icon(tab.icon));
  const text = el('span', `${cls}-text`);
  const title = el('span', `${cls}-title`);
  title.append(el('strong', '', tab.label));
  const locked = pageLocked('cashback');
  // Según su solicitud (la última que vio en Cashback): «10%», «Pendiente» o nada.
  const estado = cbCachedState()?.estado;
  const badge = estado === 'aprobado' ? '' : estado === 'pendiente' ? 'PENDIENTE' : '10%';
  if (badge && !locked) title.append(el('span', `${cls}-badge${estado === 'pendiente' ? ` ${cls}-badge--wait` : ''}`, badge));
  text.append(title, el('small', '', estado === 'aprobado' ? 'Cobra cada día en USDT' : 'Cada día en USDT'));
  a.append(ico, text);
  if (locked) {
    const lock = icon('i-lock');
    lock.setAttribute('class', `${cls}-lock`);
    a.append(lock);
  }
  return a;
}

function buildSide(page) {
  const { locked } = depositState();
  const side = el('aside', 'side');
  side.setAttribute('aria-label', 'Menú del área de socios');
  const brand = el('a', 'side__brand');
  brand.href = PANEL_URL;
  const mark = icon('logo-mark');
  mark.setAttribute('class', 'side__mark');
  // El logo en su cuadrado, como la marca de una app.
  const tile = el('span', 'side__tile');
  tile.append(mark);
  // Marca de agua para los streams: «xztraders.com» en el sitio del logo.
  const name = el('span', 'side__name side__name--site', 'xztraders.com');
  name.append(el('small', '', 'Trading Profesional'));
  brand.append(tile, name);

  const nav = el('nav', 'side__nav');
  nav.append(cashbackLink(page, 'side__cb'));
  const step = nextStep();
  if (step) nav.append(stepCard(step, 'side'));
  for (const [title, pages, opts = {}] of SIDE_GROUPS) {
    let box = nav;
    if (opts.fold) {
      // Título que pliega y despliega el grupo (con su flecha).
      const open = sideFoldOpen(pages, page);
      const head = el('button', 'side__group side__group--fold');
      head.type = 'button';
      head.dataset.sideFold = '';
      head.setAttribute('aria-expanded', String(open));
      head.setAttribute('aria-controls', 'side-fold-herramientas');
      const chev = svgEl('svg', { class: 'side__chev', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
      chev.append(svgEl('path', { d: 'm9 6 6 6-6 6', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      head.append(el('span', '', title), chev);
      box = el('div', 'side__fold');
      box.id = 'side-fold-herramientas';
      box.hidden = !open;
      head.addEventListener('click', () => {
        const now = head.getAttribute('aria-expanded') !== 'true';
        head.setAttribute('aria-expanded', String(now));
        box.hidden = !now;
        try {
          localStorage.setItem(SIDE_FOLD_KEY, now ? '1' : '0');
        } catch { /* sin log: almacenamiento del navegador (privado o lleno): no se recuerda */ }
      });
      nav.append(head, box);
    } else nav.append(el('p', 'side__group', title));
    for (const id of pages) {
      const tab = MEMBER_TABS.find((t) => t.page === id);
      const link = sideLink(tab.href, tab.label, tab.icon, { current: id === page, hot: tab.hot, soon: tab.soon, locked: pageLocked(id) });
      box.append(link);
    }
  }
  nav.append(el('p', 'side__group', 'Comunidad'));
  // Grupo Privado (antes «Grupo Señales»; lo pidió el dueño el 31-12-2026): los mismos pasos en el bot, en una sola página.
  nav.append(sideLink('/socios/notificaciones/', 'Grupo Privado', 'i-bell', { current: page === 'notificaciones', locked: pageLocked('notificaciones') }));
  nav.append(sideLink(LINKS.contact, 'Soporte', 'i-chat', { external: true }));

  const trade = el('a', 'side__trade');
  trade.href = LINKS.trade;
  trade.target = '_blank';
  trade.rel = 'noopener';
  // En una línea, como una tarjeta «Go Pro»; la explicación, al pasar el ratón.
  trade.title = 'Cada operación sube tu nivel';
  const tradeGo = icon('i-arrow-up');
  tradeGo.setAttribute('class', 'side__trade-go');
  trade.append(icon('i-sparkles'), el('span', 'side__trade-label', TRADE_LABEL), tradeGo);

  const user = el('div', 'side__user');
  const who = el('div', 'side__who');
  who.append(el('code', '', ''), el('small', '', myRankName()));
  who.querySelector('code').dataset.uid = '';
  const eye = el('button', 'side__icon');
  eye.type = 'button';
  eye.dataset.uidToggle = '';
  eye.setAttribute('aria-label', 'Mostrar UID');
  eye.append(icon('i-eye'));
  const out = el('button', 'side__icon');
  out.type = 'button';
  out.dataset.logout = '';
  out.setAttribute('aria-label', 'Salir');
  out.title = 'Salir';
  out.append(icon('i-logout'));
  // El círculo con la foto del perfil (o las iniciales) y el nivel: lleva a Mi perfil.
  const me = el('a', 'side__me');
  me.href = '/socios/perfil/';
  me.title = 'Mi perfil';
  if (page === 'perfil') me.setAttribute('aria-current', 'page');
  const avatar = el('span', 'side__avatar');
  avatar.dataset.meAvatar = '';
  who.querySelector('small').dataset.meSub = who.querySelector('small').textContent;
  who.querySelector('small').dataset.meOnly = ''; // poco sitio: el alias en lugar del nivel
  me.append(avatar, who);
  user.append(me, eye, out);

  side.append(brand, nav, trade, user);
  return side;
}

/* Móvil y tableta: abajo, un dock flotante con lo que más se usa (Inicio,
   Scalping 1MIN, Herramientas, Intradía 1H y Más; Scalping Japonés y la Academia,
   en «Más»). «Herramientas» (antes «Mercado») abre un panel con todas
   las herramientas de mercado, cada una con su descripción; «Más» abre el
   resto (progreso, comunidad, tu cuenta y Salir). «Operar» va arriba. */
const MOBILE_BAR = ['panel', 'tradingview', 'mercado', 'intradia', 'menu'];
const MARKET_PAGES = ['volumen', 'fibonacci', 'liquidaciones', 'noticias', 'calendario', 'ciclo'];
// Para qué sirve cada una, en pocas palabras (en la lista de «Mercado»).
const MARKET_HINTS = {
  tradingview: 'Nuestro indicador en 1 minuto',
  volumen: 'Dónde está el volumen',
  fibonacci: 'Retrocesos y zona dorada',
  liquidaciones: 'Dónde se liquida el mercado',
  noticias: 'Lo que mueve el mercado',
  calendario: 'Noticias de EE. UU. de la semana',
  ciclo: 'En qué fase está Bitcoin',
};
const MOBILE_GROUPS = [
  ['Estrategia', ['estrategia', 'academia']],
  ['Tu progreso', ['ranking', 'indicadores', 'beneficios', 'exchanges']],
];

// En la barra de abajo, el nombre corto si lo hay (Scalping Japonés → Japonés).
function tabLabel(tab, bar = false) {
  return bar && tab.short ? tab.short : tab.label;
}

function buildMobileBar(page) {
  const bar = el('nav', 'tabbar mbar');
  bar.setAttribute('aria-label', 'Área de socios');
  const inMarket = MARKET_PAGES.includes(page);
  const inBar = MOBILE_BAR.includes(page);
  for (const id of MOBILE_BAR) {
    let a;
    if (id === 'mercado' || id === 'menu') {
      a = el('button', `tabbar__link mbar__open mbar__open--${id}`);
      a.type = 'button';
      a.dataset.menuOpen = id === 'mercado' ? 'mercado' : 'mas';
      a.setAttribute('aria-haspopup', 'dialog');
      a.setAttribute('aria-expanded', 'false');
      const current = id === 'mercado' ? inMarket : !inBar && !inMarket;
      if (current) a.setAttribute('aria-current', 'page');
      a.append(icon(id === 'mercado' ? 'i-analysis' : 'i-menu'), el('span', '', id === 'mercado' ? 'Herramientas' : 'Más'));
      if (current) a.append(el('span', 'xz-pill'));
      // Hay un paso pendiente (arriba del menú «Más»): un punto en el botón.
      if (id === 'menu' && nextStep()) a.append(el('span', 'mbar__dot'));
    } else {
      const tab = MEMBER_TABS.find((t) => t.page === id);
      a = el('a', 'tabbar__link');
      a.href = tab.href;
      if (id === page) a.setAttribute('aria-current', 'page');
      a.append(icon(tab.icon), el('span', '', tabLabel(tab, true)));
      if (id === page) a.append(el('span', 'xz-pill'));
      if (pageLocked(id)) {
        const lock = icon('i-lock');
        lock.setAttribute('class', 'tabbar__lock');
        a.append(lock);
      }
    }
    bar.append(a);
  }
  return bar;
}

function buildMobileMenu(page) {
  const { locked } = depositState();
  const menu = el('div', 'mmenu');
  menu.dataset.mmenu = '';
  menu.hidden = true;
  const backdrop = el('div', 'mmenu__backdrop');
  backdrop.dataset.menuClose = '';

  const closeButton = () => {
    const close = el('button', 'mmenu__icon mmenu__close');
    close.type = 'button';
    close.dataset.menuClose = '';
    close.setAttribute('aria-label', 'Cerrar el menú');
    close.append(icon('i-close'));
    return close;
  };
  const newSheet = (mode, label) => {
    const sheet = el('div', `mmenu__sheet mmenu__sheet--${mode}`);
    sheet.dataset.sheet = mode;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', label);
    sheet.append(el('span', 'mmenu__grip'));
    return sheet;
  };
  const depositNote = () => {
    const note = el('a', 'mmenu__deposit');
    note.href = '/socios/#tareas';
    note.append(icon('i-lock'), el('span', '', `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} para desbloquear todo`));
    return note;
  };

  // Panel «Mercado»: lista con icono, nombre y para qué sirve
  const market = newSheet('mercado', 'Herramientas de mercado');
  const mhead = el('div', 'mmenu__head mmenu__head--title');
  const mtitle = el('div', 'mmenu__who');
  mtitle.append(el('strong', '', 'Herramientas'), el('small', '', 'Gráficos y datos para operar'));
  mhead.append(mtitle, closeButton());
  market.append(mhead);
  if (locked) market.append(depositNote());
  const list = el('div', 'mmenu__list');
  for (const id of MARKET_PAGES) {
    const tab = MEMBER_TABS.find((t) => t.page === id);
    const lock = pageLocked(id);
    const a = el('a', `mmenu__row${id === page ? ' is-current' : ''}${lock ? ' is-locked' : ''}`);
    a.href = tab.href;
    if (id === page) a.setAttribute('aria-current', 'page');
    const ico = el('span', 'mmenu__row-icon');
    ico.append(icon(tab.icon));
    const text = el('span', 'mmenu__row-text');
    text.append(el('strong', '', tab.label), el('small', '', MARKET_HINTS[id] || PAGE_META[id]?.[1] || ''));
    a.append(ico, text);
    if (lock) {
      const l = icon('i-lock');
      l.setAttribute('class', 'mmenu__row-lock');
      a.append(l);
    } else {
      const go = icon('i-arrow');
      go.setAttribute('class', 'mmenu__row-go');
      a.append(go);
    }
    list.append(a);
  }
  market.append(list);

  // Panel «Más»: tu cuenta arriba, el resto por grupos y abajo Operar y Salir
  const more = newSheet('mas', 'Más secciones');
  const head = el('div', 'mmenu__head');
  // Tu foto (o las iniciales), el UID y el alias con el nivel: lleva a Mi perfil.
  const me = el('a', 'mmenu__me');
  me.href = '/socios/perfil/';
  me.setAttribute('aria-label', 'Mi perfil');
  const avatar = el('span', 'side__avatar mmenu__avatar');
  avatar.dataset.meAvatar = '';
  const who = el('div', 'mmenu__who');
  const uid = el('code', '', '');
  uid.dataset.uid = '';
  const tier = el('small', '', myRankName());
  tier.dataset.meSub = tier.textContent;
  who.append(uid, tier);
  me.append(avatar, who);
  const eye = el('button', 'mmenu__icon');
  eye.type = 'button';
  eye.dataset.uidToggle = '';
  eye.setAttribute('aria-label', 'Mostrar UID');
  eye.append(icon('i-eye'));
  head.append(me, eye, closeButton());
  more.append(head);
  more.append(cashbackLink(page, 'mmenu__cb'));
  const step = nextStep();
  if (step) more.append(stepCard(step, 'mmenu'));
  else if (locked) more.append(depositNote());

  const tile = (href, label, iconId, { current = false, external = false, soon = false, lock = false, daily = false, hot = false } = {}) => {
    const a = el('a', `mmenu__tile${current ? ' is-current' : ''}${lock ? ' is-locked' : ''}`);
    a.href = href;
    if (external) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    if (current) a.setAttribute('aria-current', 'page');
    a.append(icon(iconId), el('span', '', label));
    if (soon) a.append(el('span', 'mmenu__badge mmenu__badge--hot mmenu__badge--soon', 'PRONTO'));
    if (hot) a.append(el('span', 'mmenu__badge mmenu__badge--hot', 'HOT'));
    if (daily) a.append(el('span', 'mmenu__badge mmenu__badge--daily', 'DIARIO'));
    if (lock) {
      const l = icon('i-lock');
      l.setAttribute('class', 'mmenu__badge mmenu__badge--lock');
      a.append(l);
    }
    return a;
  };
  const group = (title, tiles) => {
    const box = el('section', 'mmenu__group');
    const grid = el('div', 'mmenu__grid');
    grid.append(...tiles);
    box.append(el('p', 'mmenu__title', title), grid);
    return box;
  };
  for (const [title, pages] of MOBILE_GROUPS) {
    more.append(
      group(
        title,
        pages.map((id) => {
          const tab = MEMBER_TABS.find((t) => t.page === id);
          // «HOT» solo en Bonos (con alguno en marcha).
          return tile(tab.href, tabLabel(tab), tab.icon, { current: id === page, lock: pageLocked(id), soon: tab.soon, hot: id === 'beneficios' && tab.hot });
        })
      )
    );
  }
  more.append(
    group('Comunidad', [
      tile('/socios/perfil/', 'Mi perfil', 'i-user', { current: page === 'perfil' }),
      tile('/socios/notificaciones/', 'Grupo Privado', 'i-bell', { current: page === 'notificaciones', lock: pageLocked('notificaciones') }),
      tile(LINKS.contact, 'Soporte', 'i-chat', { external: true }),
      installTile(),
    ])
  );
  const foot = el('div', 'mmenu__foot');
  const trade = el('a', 'btn mmenu__trade');
  trade.href = LINKS.trade;
  trade.target = '_blank';
  trade.rel = 'noopener';
  trade.append(el('span', '', TRADE_LABEL), icon('i-arrow-up'));
  const out = el('button', 'btn btn--ghost mmenu__out', 'Salir');
  out.type = 'button';
  out.dataset.logout = '';
  foot.append(trade, out);
  more.append(foot);
  menu.append(backdrop, market, more);

  // Abrir y cerrar (fondo, botón, Escape o al elegir una sección)
  let opener = null;
  const setOpen = (open, mode = 'mas', from = null) => {
    menu.hidden = !open;
    document.body.classList.toggle('menu-open', open);
    document.querySelectorAll('[data-menu-open]').forEach((b) => b.setAttribute('aria-expanded', String(open && b === from)));
    if (open) {
      opener = from;
      menu.dataset.mode = mode;
      menu.querySelectorAll('[data-sheet]').forEach((s) => (s.hidden = s.dataset.sheet !== mode));
      menu.querySelector(`[data-sheet="${mode}"] .mmenu__close`)?.focus({ preventScroll: true });
    } else {
      opener?.focus({ preventScroll: true });
    }
  };
  document.addEventListener('click', (event) => {
    const openBtn = event.target.closest('[data-menu-open]');
    if (openBtn) {
      const mode = openBtn.dataset.menuOpen || 'mas';
      if (!menu.hidden && menu.dataset.mode === mode) setOpen(false);
      else setOpen(true, mode, openBtn);
    } else if (event.target.closest('[data-menu-close]') || (event.target.closest('.mmenu__tile, .mmenu__row') && !menu.hidden)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) setOpen(false);
  });
  window.addEventListener('pageshow', () => !menu.hidden && setOpen(false));
  return menu;
}

// Señales en Telegram: el UID (oculto como en el resto de la web) y un botón
// para copiarlo entero y pegárselo al bot.
function initSignalsBot() {
  const button = document.querySelector('[data-copy-uid]');
  if (!button || !session.get()) return;
  document.querySelectorAll('[data-bingx-note]').forEach((n) => (n.hidden = !IS_BINGX));
  currentUid = sessionUid();
  renderUid();
  const label = button.querySelector('span');
  button.addEventListener('click', async () => {
    const uid = sessionUid();
    try {
      await navigator.clipboard.writeText(uid);
      label.textContent = '¡Copiado!';
    } catch { // sin log: el navegador no deja copiar: se enseña el UID para copiarlo a mano
      // Sin portapapeles: se enseña el UID entero para copiarlo a mano.
      uidVisible = true;
      renderUid();
      label.textContent = 'Cópialo a mano';
    }
    setTimeout(() => (label.textContent = 'Copiar mi UID'), 2500);
  });
}

/* YouTube (arriba, donde estaba el buscador): «YouTube» lleva al canal; cuando
   el dueño está emitiendo, «EN DIRECTO» en rojo y lleva a ese directo. GET
   /api/directo (src/directo.js), cada 2 minutos mientras la página está a la
   vista. Si el servidor no responde, se queda en «YouTube» (nunca un «EN
   DIRECTO» falso). Solo se aceptan enlaces a un vídeo de YouTube. */
const LIVE_CHANNEL = 'https://www.youtube.com/@baezza/';
const LIVE_REFRESH_MS = 2 * 60_000;
const LIVE_WATCH = /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/;

function paintLive(btn, data) {
  const live = data?.live === true && typeof data?.url === 'string' && LIVE_WATCH.test(data.url);
  btn.classList.toggle('is-live', live);
  btn.href = live ? data.url : LIVE_CHANNEL;
  btn.querySelector('.live-btn__txt').textContent = live ? 'EN DIRECTO' : 'YouTube';
  btn.setAttribute('aria-label', live ? 'En directo ahora en YouTube: ver el directo' : 'XZ TRADERS en YouTube');
  btn.title = live ? 'Estamos en directo en YouTube' : 'Nuestro canal de YouTube';
}

function ytIcon() {
  const svg = svgEl('svg', { class: 'live-btn__yt', viewBox: '0 0 24 17', 'aria-hidden': 'true' });
  svg.append(svgEl('rect', { width: 24, height: 17, rx: 4.5, fill: '#ff0033' }), svgEl('path', { d: 'M9.6 4.8v7.4L15.9 8.5z', fill: '#fff' }));
  return svg;
}

function buildLive() {
  const btn = el('a', 'live-btn');
  btn.target = '_blank';
  btn.rel = 'noopener';
  btn.dataset.live = '';
  btn.append(ytIcon(), el('span', 'live-btn__dot'), el('span', 'live-btn__txt', 'YouTube'));
  paintLive(btn, null);
  let timer = 0;
  const check = async () => {
    clearTimeout(timer);
    if (document.hidden) return;
    try {
      const res = await fetch(API.directo, { cache: 'no-store' });
      paintLive(btn, res.ok ? await res.json() : null);
    } catch (err) {
      logWeb('directo', err);
      paintLive(btn, null);
    }
    timer = setTimeout(check, LIVE_REFRESH_MS);
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) check();
  });
  check();
  return btn;
}

/* Arriba, al lado de YouTube (lo pidió el dueño el 29-12-2026): si la cuenta
   del exchange está verificada, «✓ LBANK verificado» (o BingX); si no, «LBANK
   sin verificar» en ámbar (en el móvil, solo el nombre), que lleva a la verificación del UID del Inicio
   (/socios/#tareas: «Ya me he registrado», cambiar el UID, «¿No te
   detectamos?»). Sale del token de la sesión (stats.pending, como el
   siguiente paso); se repinta al guardar una sesión nueva. Demo o sin datos:
   nada. */
function verifyState() {
  const data = sessionData();
  const stats = data?.stats;
  if (!stats || data.demo) return null;
  return { ok: !stats.pending, exchange: sessionExchange() === 'bingx' ? 'BingX' : 'LBANK' };
}

function paintVerify() {
  const node = document.querySelector('[data-verify]');
  if (!node) return;
  const st = verifyState();
  node.hidden = !st;
  if (!st) return;
  const ok = st.ok;
  node.classList.toggle('is-ok', ok);
  node.classList.toggle('is-pending', !ok);
  const label = ok ? `Cuenta de ${st.exchange} verificada` : `Cuenta de ${st.exchange} sin verificar: verifica tu UID`;
  node.setAttribute('aria-label', label);
  node.title = label;
  if (ok) node.removeAttribute('href');
  else node.href = '/socios/#tareas';
  const ic = icon(ok ? 'i-shield' : 'i-alert');
  ic.setAttribute('class', 'verify-btn__ic');
  const text = el('span', 'verify-btn__txt');
  // «LBANK verificado» / «LBANK sin verificar» (en el móvil, solo «LBANK»).
  text.append(el('b', '', st.exchange), el('span', 'verify-btn__long', ok ? ' verificado' : ' sin verificar'));
  node.replaceChildren(ic, text);
}

function buildVerify() {
  const node = el('a', 'verify-btn');
  node.dataset.verify = '';
  node.hidden = true;
  return node;
}

function initMemberNav() {
  const page = document.body.dataset.page;
  if (!session.get() || !MEMBER_PAGES.includes(page)) return;

  // Menú lateral (escritorio) y título de la página en la barra de arriba.
  document.body.prepend(buildSide(page));
  document.body.classList.add('has-side');
  // La foto del perfil (o las iniciales) arriba a la derecha: lleva a Mi perfil.
  const me = el('a', 'dash-nav__me');
  me.href = '/socios/perfil/';
  me.setAttribute('aria-label', 'Mi perfil');
  me.dataset.meAvatar = '';
  if (page === 'perfil') me.setAttribute('aria-current', 'page');
  document.querySelector('.dash-nav')?.prepend(me);
  paintProfile();
  loadProfileOnce();
  const [title, subtitle] = PAGE_META[page] || [];
  if (title) {
    const head = el('div', 'nav__title');
    head.append(el('strong', '', title), el('span', '', subtitle));
    document.querySelector('.nav__inner .brand')?.after(head);
  }
  // YouTube (o «EN DIRECTO»), a la derecha del título (donde estaba el buscador).
  const live = buildLive();
  (document.querySelector('.nav__title') || document.querySelector('.nav__inner .brand'))?.after(live);
  // Verificado en LBANK o BingX (o «Sin verificar»), justo después de YouTube.
  live.after(buildVerify());
  paintVerify();

  const build = (className) => {
    const nav = el('nav', className);
    nav.setAttribute('aria-label', 'Área de socios');
    for (const tab of MEMBER_TABS) {
      if (tab.off || (tab.trade && className === 'tabs')) continue;
      const a = el('a', `${className}__link${tab.trade ? ` ${className}__link--trade` : ''}`);
      a.href = tab.trade ? LINKS.trade : tab.href;
      if (tab.trade) {
        a.target = '_blank';
        a.rel = 'noopener';
      }
      if (tab.page === page) a.setAttribute('aria-current', 'page');
      a.append(icon(tab.icon), el('span', '', className === 'tabbar' && tab.short ? tab.short : tab.label));
      if (tab.hot) {
        a.classList.add('is-hot');
        a.append(el('span', `${className}__hot`, 'HOT'));
      }
      if (pageLocked(tab.page)) {
        a.classList.add('is-locked');
        const lock = icon('i-lock');
        lock.setAttribute('class', `${className}__lock`);
        a.append(lock);
      }
      nav.append(a);
    }
    return nav;
  };

  document.querySelector('.nav__inner .brand')?.after(build('tabs'));
  // Escritorio: "Operar en LBANK" siempre a mano, arriba a la derecha.
  // Móvil y tableta: el mismo botón, más corto («Operar»).
  const trade = el('a', 'btn btn--sm dash-nav__trade');
  trade.href = LINKS.trade;
  trade.target = '_blank';
  trade.rel = 'noopener';
  trade.setAttribute('aria-label', TRADE_LABEL);
  trade.append(el('span', 'dash-nav__trade-long', TRADE_LABEL), el('span', 'dash-nav__trade-short', 'Operar'), icon('i-arrow-up'));
  document.querySelector('.dash-nav')?.prepend(trade);
  // Marca de agua para los streams: «xztraders.com» al lado del logo de
  // arriba (móvil y tableta; en escritorio va en el menú lateral).
  const brandName = document.querySelector('.nav__inner .brand .brand__name');
  if (brandName) {
    brandName.textContent = 'xztraders.com';
    brandName.classList.add('brand__name--site');
  }
  currentUid = sessionUid();
  renderUid();
  // Se vuelve a ajustar si cambia el ancho de la ventana o de cualquier parte
  // del menú (al cargar la fuente, al poner el UID…).
  fitMemberNav();
  let frame = 0;
  const refit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fitMemberNav);
  };
  const inner = document.querySelector('.nav__inner');
  if (inner && 'ResizeObserver' in window) {
    const observer = new ResizeObserver(refit);
    observer.observe(inner);
    for (const child of inner.children) observer.observe(child);
  }
  window.addEventListener('resize', refit);
  document.fonts?.addEventListener?.('loadingdone', refit);
  // Móvil y tableta: barra de abajo con 5 botones y el resto en «Menú».
  document.body.append(buildMobileBar(page), buildMobileMenu(page));
  document.body.classList.add('has-tabbar');
  renderUid();
  document.querySelectorAll('.nav__links').forEach((n) => (n.hidden = true));

  // En las páginas de socio, el botón de la derecha pasa a "Salir".
  const login = document.querySelector('[data-nav-login]');
  if (login) {
    const out = el('button', 'btn btn--ghost btn--sm', 'Salir');
    out.type = 'button';
    out.dataset.logout = '';
    login.replaceWith(out);
  }
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-logout]')) logout();
});

// Con sesión abierta, el logo y los botones de entrar llevan al panel y se
// ocultan los enlaces a la portada (página de entrar). Ver también
// session-redirect.js, que lleva de la portada al panel.
/* ---------- Perfil del socio (/socios/perfil/, API /api/perfil, src/perfil.js)
   El alias y la foto se guardan en este navegador (localStorage, PROFILE_KEY)
   para pintarlos al momento en el menú de cada página; se piden a la API una
   vez por pestaña (sessionStorage) y al cambiarlos. */
const PROFILE_KEY = 'xz_perfil';

function profileCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(PROFILE_KEY));
    return cached && cached.acc && cached.acc === sessionData()?.acc ? cached : null;
  } catch { // sin log: almacenamiento del navegador (privado o lleno)
    return null;
  }
}

function saveProfile(perfil) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ acc: sessionData()?.acc, alias: perfil.alias || null, foto: perfil.foto || null }));
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  paintProfile();
}

// Iniciales: las del alias, o las dos primeras letras del UID.
function profileInitials(alias) {
  if (alias) {
    const words = alias.split(/[\s._-]+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : alias.slice(0, 2)).toUpperCase();
  }
  return String(sessionData()?.uid || '').replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || 'XZ';
}

function paintAvatar(node, { alias, foto }) {
  node.replaceChildren();
  node.classList.toggle('has-photo', Boolean(foto));
  if (foto) {
    const img = el('img');
    img.src = foto;
    img.alt = '';
    img.decoding = 'async';
    node.append(img);
  } else {
    node.append(el('span', '', profileInitials(alias)));
  }
}

function paintProfile() {
  const cached = profileCache() || {};
  document.querySelectorAll('[data-me-avatar]').forEach((node) => paintAvatar(node, cached));
  document.querySelectorAll('[data-me-sub]').forEach((node) => {
    node.textContent = 'meOnly' in node.dataset ? cached.alias || node.dataset.meSub : [cached.alias, node.dataset.meSub].filter(Boolean).join(' · ');
  });
}

async function profileApi(body) {
  try {
    const res = await fetch(API.perfil, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${session.get()}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const fallback = res.status === 429 ? 'rate_limited' : 'unavailable';
    const data = await res.json().catch(() => null);
    return data && typeof data.ok === 'boolean' ? data : { ok: false, code: fallback };
  } catch (err) {
    logWeb('api perfil', err);
    return { ok: false, code: 'unavailable' };
  }
}

// Una vez por pestaña (o si no hay copia): el alias y la foto, de la API.
function loadProfileOnce() {
  const data = sessionData();
  if (!data?.acc || data.demo || document.body.dataset.page === 'perfil') return;
  try {
    if (profileCache() && sessionStorage.getItem('xz_perfil_ok')) return maybeAliasPopup();
    sessionStorage.setItem('xz_perfil_ok', '1');
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  const load = () =>
    profileApi().then((res) => {
      if (!res.ok) return;
      saveProfile(res.perfil);
      maybeAliasPopup();
    });
  if (document.prerendering) document.addEventListener('prerenderingchange', load, { once: true });
  else load();
}

/* Popup «Elige tu alias»: a quien aún no tiene alias, como mucho una vez cada
   24 horas (por cuenta, en este navegador), para que salga con su nombre en
   el Ranking semanal en lugar del UID con asteriscos. Ni en Mi perfil, ni en
   la cuenta de prueba, ni en la master. El alias no se puede repetir: si otro
   socio lo tiene, el servidor responde alias_taken. */
const ALIAS_POP_MS = 24 * 3_600_000;
const aliasPopKey = () => `xz_alias_pop:${sessionData()?.acc}`;

function maybeAliasPopup() {
  const data = sessionData();
  if (!data?.acc || data.demo || data.master || document.body.dataset.page === 'perfil') return;
  const cached = profileCache();
  if (!cached || cached.alias) return;
  let last = 0;
  try {
    last = Number(localStorage.getItem(aliasPopKey())) || 0;
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  if (Date.now() - last < ALIAS_POP_MS || document.querySelector('[data-alias-pop]')) return;
  setTimeout(showAliasPopup, 1200);
}

function showAliasPopup() {
  if (document.querySelector('[data-alias-pop]') || profileCache()?.alias) return;
  try {
    localStorage.setItem(aliasPopKey(), String(Date.now()));
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  const before = document.activeElement;
  const pop = el('div', 'alias-pop');
  pop.dataset.aliasPop = '';
  const card = el('div', 'alias-pop__card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'alias-pop-title');
  const close = el('button', 'alias-pop__x');
  close.type = 'button';
  close.setAttribute('aria-label', 'Cerrar');
  close.append(icon('i-close'));
  const badge = el('span', 'alias-pop__icon');
  badge.append(icon('i-trophy'));
  const title = el('h2', 'alias-pop__title', 'Elige tu alias');
  title.id = 'alias-pop-title';
  const text = el('p', 'alias-pop__text', 'Así sales en el Ranking semanal, en lugar de tu UID con asteriscos. Que todos vean quién manda.');
  const form = el('form', 'alias-pop__form');
  form.noValidate = true;
  const input = el('input', 'login__input alias-pop__input');
  Object.assign(input, { type: 'text', name: 'alias', maxLength: 20, autocomplete: 'nickname', placeholder: 'Tu alias' });
  input.setAttribute('aria-label', 'Alias');
  // Telegram (opcional): solo lo vemos nosotros, para poder escribirle.
  const tgBox = el('label', 'alias-pop__tg');
  const tgLabel = el('span', 'alias-pop__tg-label', 'Tu Telegram ');
  tgLabel.append(el('small', '', '(opcional)'));
  const tgInput = el('input', 'login__input alias-pop__input');
  Object.assign(tgInput, { type: 'text', name: 'telegram', maxLength: 40, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: '@usuario' });
  tgInput.setAttribute('aria-label', 'Usuario de Telegram (opcional)');
  const tgNote = el('p', 'alias-pop__tg-note');
  tgNote.append(icon('i-lock'), document.createTextNode('Oculto: no sale en el Ranking ni lo ven otros socios.'));
  tgBox.append(tgLabel, tgInput, tgNote);
  const save = el('button', 'btn alias-pop__save', 'Guardar alias');
  save.type = 'submit';
  const msg = el('p', 'alias-pop__msg');
  msg.setAttribute('role', 'status');
  const later = el('button', 'alias-pop__later', 'Ahora no');
  later.type = 'button';
  const hint = el('p', 'alias-pop__hint', 'De 2 a 20 letras o números. No puede ser el de otro socio. Lo cambias cuando quieras en Mi perfil.');
  form.append(input, tgBox, save);
  card.append(close, badge, title, text, form, msg, hint, later);
  pop.append(card);
  document.body.append(pop);
  requestAnimationFrame(() => pop.classList.add('is-open'));
  input.focus();

  const shut = () => {
    pop.classList.remove('is-open');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => pop.remove(), 250);
    if (before && before.focus) before.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') shut();
    // El foco no sale del popup (Tab).
    if (e.key === 'Tab') {
      const items = [...card.querySelectorAll('button, input')].filter((n) => !n.disabled);
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    }
  };
  document.addEventListener('keydown', onKey);
  close.addEventListener('click', shut);
  later.addEventListener('click', shut);
  pop.addEventListener('click', (e) => e.target === pop && shut());
  const say = (t, ok = false) => {
    msg.textContent = t;
    msg.classList.toggle('is-ok', ok);
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alias = input.value.replace(/\s+/g, ' ').trim();
    if (alias.length < 2 || alias.length > 20 || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(alias)) return say(PROFILE_ERRORS.bad_alias), input.focus();
    const telegram = cleanTelegramWeb(tgInput.value);
    if (telegram === undefined) return say(PROFILE_ERRORS.bad_telegram), tgInput.focus();
    save.disabled = true;
    // El Telegram solo se manda si lo ha escrito (si no, no se toca).
    const res = await profileApi({ accion: 'alias', alias, ...(telegram ? { telegram } : {}) });
    save.disabled = false;
    if (!res.ok) {
      if (res.code === 'no_session') return logout(true);
      say(PROFILE_ERRORS[res.code] || PROFILE_ERRORS.unavailable);
      return (res.code === 'bad_telegram' ? tgInput : input).focus();
    }
    saveProfile(res.perfil);
    card.classList.add('is-done');
    say(`¡Listo, ${res.perfil.alias}! Así saldrás en el Ranking en la próxima actualización (cada hora).`, true);
    setTimeout(shut, 2600);
  });
}

// Como cleanTelegram de src/perfil.js: «@nombre», con o sin @ o el enlace
// t.me/nombre; '' → null; undefined si no vale.
function cleanTelegramWeb(value) {
  const name = String(value || '').trim().replace(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//i, '').replace(/^@/, '').replace(/\/+$/, '');
  if (!name) return null;
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(name) ? `@${name}` : undefined;
}

const PROFILE_ERRORS = {
  bad_telegram: 'Ese usuario de Telegram no vale: de 5 a 32 letras, números o guion bajo (ej.: @tu_usuario).',
  bad_alias: 'Usa de 2 a 20 letras o números (vale espacio, punto, guion y guion bajo).',
  alias_taken: 'Ese alias ya lo tiene otro socio. Prueba con otro.',
  photo_type: 'Sube una foto JPG, PNG o WebP.',
  photo_big: 'Esa foto pesa demasiado: prueba con otra.',
  photo_read: 'No se pudo leer esa foto: prueba con otra.',
  bad_password: 'La contraseña actual no es correcta.',
  password_short: 'La nueva necesita al menos 8 caracteres.',
  password_long: 'La nueva es demasiado larga (máximo 128).',
  same_password: 'La nueva tiene que ser distinta de la actual.',
  mismatch: 'Las dos contraseñas nuevas no coinciden.',
  rate_limited: 'Demasiados intentos: espera unos minutos.',
  demo: 'En la cuenta de prueba no se puede cambiar nada.',
  no_session: 'Tu sesión ha caducado: vuelve a entrar.',
  unavailable: 'No se pudo guardar. Inténtalo de nuevo.',
};

// La foto, recortada en cuadrado (centro) a 256 × 256 y en JPEG de menos de 190 KB.
async function squarePhoto(file) {
  const SIZE = 256;
  let source;
  try {
    source = await createImageBitmap(file);
  } catch { // sin log: navegador sin createImageBitmap: se usa otro camino
    // Sin createImageBitmap: por un data URL (la CSP no deja blob: en img-src).
    source = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  const w = source.width;
  const h = source.height;
  if (!w || !h) throw new Error('sin tamaño');
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIZE, SIZE);
  source.close?.();
  for (const quality of [0.86, 0.75, 0.6, 0.45]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length * 0.75 < 190_000) return url;
  }
  throw new Error('demasiado grande');
}

function initProfile() {
  const root = document.querySelector('[data-prof]');
  if (!root) return;
  const data = sessionData();
  const demo = Boolean(data?.demo);
  const aliasForm = root.querySelector('[data-prof-alias]');
  const tgForm = root.querySelector('[data-prof-telegram]');
  const passForm = root.querySelector('[data-prof-pass]');
  const fileInput = root.querySelector('[data-prof-file]');
  const removeBtn = root.querySelector('[data-prof-photo-remove]');
  const photoMsg = root.querySelector('[data-prof-photo-msg]');
  const bigAvatar = root.querySelector('[data-prof-avatar]');
  let perfil = { ...(profileCache() || {}) };

  const say = (node, text, ok = false) => {
    node.textContent = text || '';
    node.classList.toggle('is-ok', Boolean(text) && ok);
    node.classList.toggle('is-error', Boolean(text) && !ok);
  };
  const errorText = (code) => PROFILE_ERRORS[code] || PROFILE_ERRORS.unavailable;
  const busy = (form, on) => form.querySelectorAll('button, input').forEach((n) => (n.disabled = on || demo));

  const render = () => {
    paintAvatar(bigAvatar, perfil);
    root.querySelector('[data-prof-name]').textContent = perfil.alias || 'Sin alias';
    root.querySelector('[data-prof-name]').classList.toggle('is-empty', !perfil.alias);
    root.querySelectorAll('[data-prof-email]').forEach((n) => (n.textContent = perfil.email || ''));
    root.querySelector('[data-prof-exchange]').textContent = perfil.exchange === 'bingx' ? 'BingX' : perfil.exchange ? 'LBANK' : '—';
    root.querySelector('[data-prof-since]').textContent = perfil.desde ? new Date(perfil.desde).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
    root.querySelector('[data-prof-upload-label]').textContent = perfil.foto ? 'Cambiar foto' : 'Subir foto';
    removeBtn.hidden = !perfil.foto || demo;
    const user = root.querySelector('[data-prof-user]');
    if (user) user.value = perfil.email || '';
    if (document.activeElement !== aliasForm.elements.alias) aliasForm.elements.alias.value = perfil.alias || '';
    if (tgForm && document.activeElement !== tgForm.elements.telegram) tgForm.elements.telegram.value = perfil.telegram || '';
  };
  const apply = (next) => {
    perfil = { ...perfil, ...next };
    saveProfile(perfil);
    render();
  };

  render();
  if (demo) {
    root.querySelector('[data-prof-demo]').hidden = false;
    root.querySelectorAll('input, button:not([data-logout])').forEach((n) => (n.disabled = true));
    root.querySelector('.prof__upload')?.classList.add('is-disabled');
    perfil = { ...perfil, exchange: sessionExchange() };
    render();
    return;
  }

  profileApi().then((res) => {
    if (res.ok) {
      apply(res.perfil);
      paintRankLine(root.querySelector('[data-prof-rank]'), res.rango);
    } else if (res.code === 'no_session') logout(true);
    else say(photoMsg, 'No se pudo cargar tu perfil. Recarga la página.');
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && file.type) return say(photoMsg, errorText('photo_type'));
    if (file.size > 15_000_000) return say(photoMsg, errorText('photo_big'));
    say(photoMsg, 'Subiendo…', true);
    let foto;
    try {
      foto = await squarePhoto(file);
    } catch (err) {
      logWeb('foto de perfil', err);
      return say(photoMsg, errorText('photo_read'));
    }
    bigAvatar.classList.add('is-busy');
    const res = await profileApi({ accion: 'foto', foto });
    bigAvatar.classList.remove('is-busy');
    if (res.ok) {
      apply({ foto: res.perfil.foto });
      say(photoMsg, 'Foto guardada.', true);
    } else say(photoMsg, errorText(res.code));
  });

  removeBtn.addEventListener('click', async () => {
    removeBtn.disabled = true;
    const res = await profileApi({ accion: 'foto', foto: null });
    removeBtn.disabled = false;
    if (res.ok) {
      apply({ foto: null });
      say(photoMsg, 'Foto quitada.', true);
    } else say(photoMsg, errorText(res.code));
  });

  aliasForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const msg = aliasForm.querySelector('.prof__msg');
    const alias = aliasForm.elements.alias.value.replace(/\s+/g, ' ').trim();
    if (alias && (alias.length < 2 || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(alias))) return say(msg, errorText('bad_alias'));
    busy(aliasForm, true);
    const res = await profileApi({ accion: 'alias', alias });
    busy(aliasForm, false);
    if (res.ok) {
      apply({ alias: res.perfil.alias });
      say(msg, res.perfil.alias ? 'Alias guardado.' : 'Alias quitado.', true);
    } else say(msg, errorText(res.code));
  });

  tgForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const msg = tgForm.querySelector('.prof__msg');
    const telegram = cleanTelegramWeb(tgForm.elements.telegram.value);
    if (telegram === undefined) return say(msg, errorText('bad_telegram'));
    busy(tgForm, true);
    const res = await profileApi({ accion: 'telegram', telegram });
    busy(tgForm, false);
    if (res.ok) {
      apply({ telegram: res.perfil.telegram });
      say(msg, res.perfil.telegram ? 'Telegram guardado.' : 'Telegram quitado.', true);
    } else say(msg, errorText(res.code));
  });

  passForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const msg = passForm.querySelector('.prof__msg');
    const { actual, nueva, repite } = passForm.elements;
    if (!actual.value) return say(msg, errorText('bad_password')), actual.focus();
    if (nueva.value.length < 8) return say(msg, errorText('password_short')), nueva.focus();
    if (nueva.value !== repite.value) return say(msg, errorText('mismatch')), repite.focus();
    busy(passForm, true);
    say(msg, '');
    const res = await profileApi({ accion: 'clave', actual: actual.value, nueva: nueva.value });
    busy(passForm, false);
    if (res.ok) {
      passForm.reset();
      say(msg, 'Contraseña cambiada. Te hemos enviado un email de aviso.', true);
    } else {
      say(msg, errorText(res.code));
      if (res.code === 'bad_password') actual.focus();
    }
  });
}

function initSessionNav() {
  if (!session.get()) return;
  document.querySelectorAll('[data-nav-login], #mobile-cta a, [data-home]').forEach((a) => {
    a.href = PANEL_URL;
    a.removeAttribute('target');
    a.removeAttribute('rel');
  });
  document.querySelectorAll('[data-public-only]').forEach((n) => (n.hidden = true));
  document.querySelectorAll('[data-member-only]').forEach((n) => (n.hidden = false));
  const navLabel = document.querySelector('[data-nav-label]');
  const ctaLabel = document.querySelector('[data-cta-label]');
  if (navLabel) navLabel.textContent = 'Mi panel';
  if (ctaLabel) ctaLabel.textContent = 'Ir a mi panel';
}

// Página de acceso (/acceso/): cuentas de socio con email verificado.
// Entrar (email y contraseña), Crear cuenta (exchange, UID, email y
// contraseña), contraseña olvidada y los enlaces del email:
// /acceso/#verificar=TOKEN y /acceso/#restablecer=TOKEN.
async function accountPost(url, body) {
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    // 429: la API dice qué límite (too_many_uids o rate_limited); Netlify, sin cuerpo.
    const fallback = response.status === 429 ? 'rate_limited' : 'unavailable';
    const data = await response.json().catch(() => null);
    return data && typeof data.ok === 'boolean' ? data : { ok: false, code: fallback };
  } catch (err) {
    logWeb('api', err);
    return { ok: false, code: 'unavailable' };
  }
}

function initLogin() {
  const form = document.getElementById('login-form');
  const result = document.getElementById('login-result');
  if (!form || !result) return;
  const registerForm = document.getElementById('register-form');
  const forgotForm = document.getElementById('forgot-form');
  const resetForm = document.getElementById('reset-form');
  const panes = document.querySelectorAll('[data-acc-pane]');
  const tabs = document.querySelector('[data-acc-tabs]');
  const msgText = document.querySelector('[data-acc-msg]');
  const resend = document.querySelector('[data-acc-resend]');
  const LEADS = {
    entrar: ['Accede a tu panel', 'Entra con tu email. ¿Venías con tu UID? Crea tu cuenta una sola vez.'],
    registro: ['Crea tu cuenta de socio', 'Con tu UID de LBANK o BingX (con el enlace de XZ TRADERS), tu email y una contraseña.'],
    olvido: ['Recupera tu contraseña', 'Te mandamos un enlace para elegir una nueva.'],
    restablecer: ['Elige tu contraseña nueva', 'Al guardarla, entras a tu panel.'],
  };
  let pendingEmail = '';

  const show = (name, { focus = true, keepResult = false } = {}) => {
    panes.forEach((p) => {
      p.hidden = p.dataset.accPane !== name;
    });
    tabs?.querySelectorAll('[data-acc-tab]').forEach((t) => {
      const on = t.dataset.accTab === name;
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-selected', String(on));
    });
    if (tabs) tabs.hidden = !(name === 'entrar' || name === 'registro');
    if (LEADS[name]) {
      setText('[data-acc-title]', LEADS[name][0]);
      setText('[data-acc-lead]', LEADS[name][1]);
    }
    if (!keepResult) result.replaceChildren();
    // El aviso, justo encima del botón del formulario que se ve.
    const pane = document.querySelector(`[data-acc-pane="${name}"]`);
    const submit = pane?.querySelector('button[type="submit"]');
    if (submit) submit.before(result);
    else pane?.after(result);
    if (focus) document.querySelector(`[data-acc-pane="${name}"] input:not([type="hidden"])`)?.focus({ preventScroll: true });
  };
  // Pantalla de mensaje (email enviado, activando la cuenta…).
  const message = (title, text, { withResend = false, back = true } = {}) => {
    show('mensaje', { focus: false });
    setText('[data-acc-title]', title);
    setText('[data-acc-lead]', '');
    if (msgText) msgText.textContent = text;
    if (resend) resend.hidden = !withResend;
    document.querySelectorAll('[data-acc-pane="mensaje"] [data-acc-go]').forEach((b) => (b.hidden = !back));
  };

  tabs?.addEventListener('click', (event) => {
    const t = event.target.closest('[data-acc-tab]');
    if (t) show(t.dataset.accTab);
  });
  // Ver u ocultar la contraseña.
  document.querySelectorAll('[data-acc-eye]').forEach((b) =>
    b.addEventListener('click', () => {
      const input = b.parentElement.querySelector('input');
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      b.setAttribute('aria-pressed', String(!showing));
      b.setAttribute('aria-label', showing ? 'Mostrar contraseña' : 'Ocultar contraseña');
      b.querySelector('use')?.setAttribute('href', showing ? '#i-eye' : '#i-eye-off');
      input.focus({ preventScroll: true });
    })
  );
  document.querySelectorAll('[data-acc-go]').forEach((b) =>
    b.addEventListener('click', () => {
      const target = b.dataset.accGo;
      // El email ya escrito pasa de un formulario a otro.
      const email = form.elements.email.value || registerForm?.elements.email.value || '';
      if (target === 'olvido' && forgotForm && !forgotForm.elements.email.value) forgotForm.elements.email.value = email;
      show(target);
    })
  );

  // LBANK o BingX en «Crear cuenta»: cambia el texto del UID y el enlace de registro.
  const uidInput = registerForm?.elements.uid;
  let loginExchange = 'lbank';
  const setExchange = (ex) => {
    loginExchange = ex === 'bingx' ? 'bingx' : 'lbank';
    const bingx = loginExchange === 'bingx';
    document.querySelectorAll('[data-login-exchange]').forEach((b) => {
      const on = b.dataset.loginExchange === loginExchange;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    setText('[data-login-label]', `UID de ${bingx ? 'BingX' : 'LBANK'}`);
    if (uidInput) uidInput.placeholder = bingx ? 'Solo números, p. ej. 1234567890' : 'Empieza por LBA, p. ej. LBA3232332';
    const join = document.querySelector('[data-login-join]');
    if (join) {
      join.href = bingx ? LINKS.bingx : LINKS.lbank;
      join.textContent = `Abrir cuenta en ${bingx ? 'BingX' : 'LBANK'}`;
    }
  };
  document.querySelector('[data-login-exchanges]')?.addEventListener('click', (event) => {
    const b = event.target.closest('[data-login-exchange]');
    if (b) {
      setExchange(b.dataset.loginExchange);
      result.replaceChildren();
    }
  });

  // Botón ocupado mientras responde la API.
  const busy = (f, on) => {
    f.classList.toggle('is-loading', on);
    const b = f.querySelector('button[type="submit"]');
    if (b) b.disabled = on;
    if (on) result.replaceChildren();
  };
  const enter = (data) => {
    saveSession(data.token, data.profile);
    window.location.assign(PANEL_URL);
  };
  const SIMPLE = ['email_invalid', 'password_short', 'password_long', 'bad_credentials', 'invalid_uid', 'email_taken', 'rate_limited', 'too_many_uids'];
  const fail = (code, f) => {
    result.replaceChildren(loginErrorBox(code, loginExchange, { support: !SIMPLE.includes(code) }));
    if (f) busy(f, false);
    // En el móvil, el aviso puede quedar debajo del teclado o del botón.
    result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const readEmail = (f) => {
    const email = f.elements.email.value.trim().toLowerCase();
    f.elements.email.value = email;
    return email;
  };
  const sentText = (email) => `Te hemos mandado un enlace a ${email} para activar tu cuenta. Si no lo ves en unos minutos, mira en Spam o Promociones.`;

  // Entrar
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = readEmail(form);
    const password = form.elements.password.value;
    if (!EMAIL_PATTERN.test(email)) return fail('email_invalid'), form.elements.email.focus();
    if (!password) return fail('bad_credentials'), form.elements.password.focus();
    busy(form, true);
    const data = await accountPost(API.login, { email, password });
    if (data.ok && data.token) return enter(data);
    if (data.code === 'not_verified') {
      pendingEmail = email;
      busy(form, false);
      return message('Confirma tu email', `Antes de entrar, confirma tu email: abre el enlace que te mandamos a ${email}. ¿No lo encuentras? Te mandamos otro.`, { withResend: true });
    }
    fail(data.code, form);
  });

  // Crear cuenta
  registerForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const uid = uidInput.value.replace(/\s+/g, '').toUpperCase();
    uidInput.value = uid;
    const email = readEmail(registerForm);
    const password = registerForm.elements.password.value;
    if (!/^[0-9A-Z]{5,24}$/.test(uid)) return fail('invalid_uid'), uidInput.focus();
    if (!EMAIL_PATTERN.test(email)) return fail('email_invalid'), registerForm.elements.email.focus();
    if (password.length < 8) return fail('password_short'), registerForm.elements.password.focus();
    busy(registerForm, true);
    const data = await accountPost(API.registro, { email, password, uid, exchange: loginExchange });
    busy(registerForm, false);
    if (!data.ok) return fail(data.code);
    pendingEmail = email;
    registerForm.elements.password.value = '';
    message('Revisa tu email', sentText(email), { withResend: true });
  });

  // Reenviar el email de confirmación
  resend?.addEventListener('click', async () => {
    if (!pendingEmail) return;
    resend.disabled = true;
    const data = await accountPost(API.reenviar, { email: pendingEmail });
    if (data.ok) {
      if (msgText) msgText.textContent = `${sentText(pendingEmail)} (Te lo hemos vuelto a mandar.)`;
      setTimeout(() => {
        resend.disabled = false;
      }, 60_000);
    } else {
      resend.disabled = false;
      fail(data.code);
    }
  });

  // Contraseña olvidada
  forgotForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = readEmail(forgotForm);
    if (!EMAIL_PATTERN.test(email)) return fail('email_invalid'), forgotForm.elements.email.focus();
    busy(forgotForm, true);
    const data = await accountPost(API.olvido, { email });
    busy(forgotForm, false);
    if (!data.ok) return fail(data.code);
    message('Revisa tu email', `Si ${email} tiene una cuenta de socio, te llegará un enlace para elegir una contraseña nueva. Caduca en 1 hora. Mira también en Spam.`);
  });

  // Enlaces del email (el token va detrás de «#»: no sale de este navegador).
  const hash = new URLSearchParams(location.hash.slice(1));
  const verifyToken = hash.get('verificar');
  const resetToken = hash.get('restablecer');
  if (verifyToken || resetToken) history.replaceState(null, '', location.pathname + location.search);
  // Enlace pegado en esta misma pestaña (solo cambia el «#»): se vuelve a cargar.
  window.addEventListener('hashchange', () => {
    if (/^#(verificar|restablecer)=/.test(location.hash)) location.reload();
  });

  resetForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = resetForm.elements.password.value;
    if (password.length < 8) return fail('password_short'), resetForm.elements.password.focus();
    busy(resetForm, true);
    const data = await accountPost(API.restablecer, { token: resetToken, password });
    if (data.ok && data.token) return enter(data);
    fail(data.code, resetForm);
  });

  const params = new URLSearchParams(location.search);
  setExchange(params.get('exchange') === 'bingx' ? 'bingx' : 'lbank');
  if (verifyToken) {
    message('Activando tu cuenta…', 'Un segundo: estamos confirmando tu email.', { back: false });
    accountPost(API.verificar, { token: verifyToken }).then((data) => {
      if (data.ok && data.token) {
        message('¡Cuenta activada!', 'Tu email está confirmado. Entrando a tu panel…', { back: false });
        setTimeout(() => enter(data), 900);
        return;
      }
      show('entrar', { focus: false });
      fail(data.code);
    });
  } else if (resetToken) {
    show('restablecer');
  } else if (params.has('registro') || params.has('exchange') || params.get('motivo') === 'registro') {
    // Venía con el UID (sesión antigua) o desde un enlace de «Crear cuenta».
    show('registro', { focus: false });
    if (params.get('motivo') === 'registro') {
      setText('[data-acc-title]', 'Crea tu acceso de socio');
      setText('[data-acc-lead]', 'Ahora se entra con email y contraseña. Créalo una sola vez: tu nivel y tu historial siguen igual.');
    }
  } else {
    show('entrar');
  }
}

const TIER_LEADS = {
  socio: 'Ya eres trader XZ: todos los indicadores son tuyos.',
  bronce: 'Tu primer nivel de socio: tu volumen ya cuenta en XZ TRADERS.',
  plata: 'Plata: operas con constancia y se nota.',
  oro: 'Estás entre los socios que más operan.',
  esmeralda: 'Esmeralda: de los socios que más operan de XZ TRADERS.',
  platino: 'Eres de los socios top de XZ TRADERS. En Diamante, mentoría 1 a 1 con Baezza.',
  diamante: 'La mentoría 1 a 1 con Baezza ya es tuya. En Élite, el Grupo Privado.',
  elite: 'Eres Élite: ya estás en el Grupo Privado. En Maestro, el WhatsApp de Baezza.',
  maestro: 'Tienes el WhatsApp de Baezza. Solo te queda un rango: Leyenda y el viaje con Baezza.',
  leyenda: 'Eres Leyenda: el rango más alto de XZ TRADERS, con el viaje con Baezza.',
};

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// Los días y meses van en hora de China (UTC+8), como los cuenta LBANK.
const lbankDate = (ts) => new Date(ts + 8 * 3_600_000);

function setMedal(node, tierId) {
  if (node) node.setAttribute('class', node.getAttribute('class').replace(/medal--(socio|bronce|plata|oro|esmeralda|platino|diamante|elite|maestro|leyenda)/, `medal--${tierId}`));
}

function setProgress(bar, fill, percent) {
  const value = Math.max(0, Math.min(100, percent));
  // Un mínimo visible para que se note que empieza a llenarse.
  fill.style.width = `${value > 0 ? Math.max(value, 1.5) : 0}%`;
  bar.setAttribute('aria-valuenow', String(Math.round(value)));
}

// UID del socio, arriba en todas las pestañas y en la tarjeta del panel:
// oculto por defecto (LBA****538). El botón del ojo lo muestra en todas
// partes y la elección se mantiene al cambiar de pestaña (hasta cerrar el
// navegador o salir).
const UID_VISIBLE_KEY = 'xz_uid_visible';
let currentUid = '';
let uidVisible = false;
try {
  uidVisible = sessionStorage.getItem(UID_VISIBLE_KEY) === '1';
} catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }

// Datos de la sesión (los firmó la API al entrar): UID y nivel para enseñarlos
// en cualquier pestaña sin esperar a la API.
function sessionData() {
  try {
    const body = session.get().split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(body))));
  } catch { // sin log: sesión ilegible: se trata como sin sesión
    return null;
  }
}

/* Depósito mínimo: sin 100 USDT (o USDC) depositados en LBANK todo sale bloqueado (la
   API no da enlaces ni la academia ni el mapa). Se sabe por el token de la
   sesión, en cualquier pestaña y sin esperar a la API. Inicio y Bonos siguen
   abiertos: en Inicio están las tareas para depositar. */
const MIN_DEPOSIT = 100;
// El depósito mínimo vale en USDT o en USDC.
const DEPOSIT_COINS = 'USDT o USDC';
const DEPOSIT_GUIDE_URL = 'https://www.lbank.com/es/support/articles/34194005185305';
const DEPOSIT_PAGES = ['estrategia', 'indicadores', 'tradingview', 'intradia', 'volumen', 'fibonacci', 'ema', 'ballenas', 'liquidaciones', 'calendario', 'noticias', 'ciclo', 'academia', 'notificaciones'];
const GATED_PAGES = { estrategia: 'el Scalping Japonés y el Indicador Japonés', tradingview: 'el Scalping 1MIN', intradia: 'el Intradía 1H', volumen: 'el Volume Profile', fibonacci: 'el Fibonacci', ema: 'la EMA 200', ballenas: 'las ballenas', liquidaciones: 'el mapa de liquidaciones', calendario: 'el calendario económico', noticias: 'las noticias', ciclo: 'el ciclo de Bitcoin', academia: 'la academia', notificaciones: 'el grupo VIP y las señales' };

// ¿Bloqueada esta pestaña? Sin depósito, las de DEPOSIT_PAGES; a los socios de
// BingX, además, las que son solo de LBANK (el cashback).
function pageLocked(id) {
  return (depositState().locked && DEPOSIT_PAGES.includes(id)) || (sessionExchange() === 'bingx' && LBANK_ONLY_PAGES.includes(id));
}

function depositState() {
  const stats = sessionData()?.stats;
  if (!stats) return { locked: false, amount: null };
  const pending = typeof stats.pending === 'string' ? stats.pending : null;
  const locked = Boolean(pending) || (stats.deposit ? stats.deposit.ok === false : stats.deposited === false);
  return { locked, pending, amount: typeof stats.deposit?.amount === 'number' ? stats.deposit.amount : null };
}

/* Siguiente paso del socio, para destacarlo arriba del menú (escritorio y
   «Más» en el móvil). Las mismas fases que los emails (src/correos.js,
   stageOf): UID sin verificar → depositar → primera operación → 30 días sin
   operar. Sale del token de la sesión, sin esperar a la API. Activos, master
   y demo: nada. */
const INACTIVE_DAYS = 30;
function nextStep() {
  const data = sessionData();
  const stats = data?.stats;
  if (!stats || data.demo || data.master || stats.master) return null;
  const tasks = '/socios/#tareas';
  if (stats.pending) {
    return stats.pending === 'not_direct'
      ? { stage: 'uid', kicker: 'Paso 1 de 3', title: 'Únete con nuestro enlace', text: 'Tu cuenta es de otro enlace. Te ayudamos.', cta: 'Ver cómo', href: tasks }
      : { stage: 'uid', kicker: 'Paso 1 de 3', title: 'Activa tu cuenta de socio', text: 'Verifica tu UID y entra en XZ TRADERS.', cta: 'Verificar', href: tasks };
  }
  if (!stats.deposited) {
    return { stage: 'deposito', kicker: 'Paso 2 de 3', title: `Desbloquea todo con ${MIN_DEPOSIT} USDT`, text: 'Lo más fácil: envía USDT o USDC desde otro exchange.', cta: 'Depositar', href: tasks };
  }
  if (!(stats.lifetime > 0)) {
    if (stats.complete === false) return null; // historial a medias: mejor no decir nada
    return { stage: 'operar', kicker: 'Paso 3 de 3', title: 'Haz tu primera operación', text: 'Pasa tus USDT a Futuros y opera: 5 pasos.', cta: 'Operar ahora', href: LINKS.trade, external: true };
  }
  const last = Number(stats.lastTrade);
  const days = last ? Math.floor((Date.now() - last) / 86_400_000) : 0;
  if (days >= INACTIVE_DAYS) {
    return { stage: 'inactivo', kicker: `${days} días sin operar`, title: 'El mercado no espera', text: 'Vuelve hoy y sigue subiendo de nivel.', cta: 'Volver a operar', href: LINKS.trade, external: true };
  }
  return null;
}

// Tarjeta del siguiente paso. where: 'side' (menú de escritorio) o 'mmenu' («Más»).
function stepCard(step, where) {
  const a = el('a', `nextstep nextstep--${step.stage} nextstep--${where}`);
  a.href = step.href;
  if (step.external) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  const top = el('span', 'nextstep__top');
  top.append(el('span', 'nextstep__dot'), el('span', '', step.kicker));
  const go = icon(step.external ? 'i-arrow-up' : 'i-arrow');
  go.setAttribute('class', `nextstep__go${step.external ? ' nextstep__go--out' : ''}`);
  const body = el('span', 'nextstep__body');
  body.append(el('strong', 'nextstep__title', step.title), el('span', 'nextstep__text', step.text));
  a.append(top, body, go);
  return a;
}

// El mismo paso, destacado en la página, debajo de la cabecera. No en las
// páginas bloqueadas (ya enseñan el aviso de depósito) ni en el Inicio, que
// tiene sus tareas, salvo para volver a operar.
function initStepBanner(gated) {
  const step = nextStep();
  if (!step || gated || !MEMBER_PAGES.includes(PAGE) || PAGE === 'perfil') return;
  if (PAGE === 'panel' && step.stage !== 'inactivo') return;
  const head = document.querySelector('main .page-head, main .dash-hero');
  if (!head) return;
  const sec = el('section', 'stepban container');
  const card = el('a', `stepban__card nextstep--${step.stage}`);
  card.href = step.href;
  if (step.external) {
    card.target = '_blank';
    card.rel = 'noopener';
  }
  const top = el('span', 'nextstep__top');
  top.append(el('span', 'nextstep__dot'), el('span', '', step.kicker));
  const body = el('span', 'stepban__body');
  body.append(top, el('strong', 'stepban__title', step.title), el('span', 'stepban__text', step.text));
  const cta = el('span', 'btn stepban__cta', step.cta);
  const go = icon(step.external ? 'i-arrow-up' : 'i-arrow');
  cta.append(go);
  card.append(body, cta);
  sec.append(card);
  head.after(sec);
}

/* ---------- Alta de socio en 3 pasos (Inicio y páginas bloqueadas)
   Cuenta con nuestro enlace → depósito mínimo → primera operación. Se ve en
   qué paso está, qué tiene que hacer (2 o 3 pasos cortos), un botón para
   hacerlo y Soporte siempre a mano. */
const ONB_STEPS = ['Tu cuenta', 'Depósito', '1.ª operación'];

function onbCopy(stage, pending) {
  const ex = EXCHANGE_NAME;
  if (stage === 1 && pending === 'not_direct') {
    return {
      title: `Tu cuenta de ${ex} es de otro enlace`,
      why: 'Para ser socio, tiene que estar creada con el enlace de XZ TRADERS.',
      how: ['Crea una cuenta nueva con nuestro enlace.', 'Cambia aquí tu UID por el de la cuenta nueva.'],
    };
  }
  if (stage === 1) {
    return {
      title: `Crea tu cuenta de ${ex} con nuestro enlace`,
      why: 'Así te reconocemos como socio de XZ TRADERS. Es gratis.',
      how: [`Pulsa «Crear cuenta» y regístrate en ${ex}.`, 'Vuelve aquí y pulsa «Ya me he registrado».'],
    };
  }
  if (stage === 2) {
    // Lo pidió el dueño (28-12-2026): a muchos socios les cuesta depositar; lo
    // más fácil es enviar USDT o USDC desde otro exchange. Va destacado.
    return {
      title: `Deposita ${MIN_DEPOSIT} USDT o USDC en ${ex}`,
      why: 'No es un pago: el dinero sigue siendo tuyo y operas con él.',
      easy: {
        tag: 'La forma más fácil',
        title: 'Envía USDT o USDC desde otro exchange',
        how: [
          `En ${ex}, pulsa «Depositar», elige USDT o USDC y copia tu dirección.`,
          'En tu otro exchange, pulsa «Retirar» y pega esa dirección.',
          'Elige la misma red en los dos. Si no coincide, el dinero se puede perder.',
          `Envía ${MIN_DEPOSIT} o un poco más: el envío tiene comisión y tienen que llegar ${MIN_DEPOSIT}.`,
        ],
        note: 'Llega en unos minutos y todo se desbloquea solo.',
      },
    };
  }
  // Guía de la primera operación (lo pidió el dueño el 29-12-2026), en el
  // mismo recuadro destacado que el depósito.
  return {
    title: 'Haz tu primera operación de futuros',
    why: 'Y desbloqueas todos los indicadores XZ TRADERS.',
    easy: {
      tag: 'Guía rápida',
      // Sin pasar los USDT de Spot a Futuros no se puede operar (lo recordó el dueño).
      title: 'Tu primera operación en 5 pasos',
      how: [
        `En ${ex}, ve a «Activos» y pulsa «Transferir».`,
        'De «Spot» a «Futuros»: pon tus USDT y confirma.',
        'Entra en «Futuros» y elige BTC/USDT.',
        'Apalancamiento bajo (1x o 2x) e importe pequeño.',
        'Pulsa Long (sube) o Short (baja). Luego, «Cerrar».',
      ],
      note: 'Vale cualquier operación, aunque sea pequeña.',
    },
    risk: 'Opera solo con lo que puedas permitirte perder. No es una recomendación de inversión.',
  };
}

// «Ya me he registrado» fuera del Inicio: pregunta al exchange y recarga.
function onbRecheck(note, onFail = null) {
  const button = el('button', 'btn btn--ghost', 'Ya me he registrado');
  button.type = 'button';
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Comprobando…';
    const data = await requestLogin(sessionUid(), { refresh: true });
    if (data.ok && data.token && !data.profile?.pending) {
      saveSession(data.token, data.profile);
      location.reload();
      return;
    }
    if (data.ok && data.token) saveSession(data.token, data.profile);
    button.disabled = false;
    button.textContent = 'Ya me he registrado';
    note.hidden = false;
    note.textContent = data.ok ? 'Aún no te vemos como socio. Responde abajo y vemos qué falla.' : (LOGIN_MESSAGES[data.code] || LOGIN_MESSAGES.unavailable).text;
    if (data.ok) onFail?.(data.profile?.pending);
  });
  return button;
}

// stage: 1, 2 o 3. what: lo que se desbloquea (páginas bloqueadas).
// extra(stage): botones y formularios del Inicio (comprobar y cambiar UID).
// need: el paso con el que se desbloquea (2 el depósito; 3 los indicadores).
function onboardCard({ stage, pending = null, amount = null, guideUrl = DEPOSIT_GUIDE_URL, what = null, need = 2, inicio = false, extra = null, doctorOpen = false, recheck = null }) {
  const c = onbCopy(stage, pending);
  const card = el('div', `onb onb--s${stage}`);

  if (what) {
    const lock = el('p', 'onb__lock');
    const left = need - stage + 1;
    lock.append(icon('i-lock'), el('span', '', left === 1 ? `Te queda 1 paso para desbloquear ${what}` : `Desbloquea ${what} en ${left} pasos`));
    card.append(lock);
  }

  const steps = el('ol', 'onb__steps');
  steps.setAttribute('aria-label', `Paso ${stage} de 3`);
  ONB_STEPS.forEach((label, i) => {
    const n = i + 1;
    const state = n < stage ? 'done' : n === stage ? 'now' : 'later';
    const li = el('li', `onb__step is-${state}`);
    if (state === 'now') li.setAttribute('aria-current', 'step');
    const dot = el('span', 'onb__dot', state === 'done' ? '' : String(n));
    if (state === 'done') dot.append(icon('i-check'));
    li.append(dot, el('span', 'onb__label', label));
    steps.append(li);
  });
  card.append(steps);

  const now = el('div', 'onb__now');
  now.append(el('p', 'onb__kicker', `Paso ${stage} de 3 · Ahora`), el('h2', 'onb__title', c.title), el('p', 'onb__why', c.why));
  if (c.how) {
    const how = el('ol', 'onb__how');
    c.how.forEach((t) => how.append(el('li', '', t)));
    now.append(how);
  }
  // Depósito («La forma más fácil») y primera operación («Guía rápida»), destacados.
  if (c.easy) {
    const easy = el('div', 'onb__easy');
    easy.dataset.onbEasy = '';
    const head = el('p', 'onb__easy-head');
    head.append(icon('i-sparkles'), el('span', 'onb__easy-tag', c.easy.tag));
    const how = el('ol', 'onb__how onb__easy-how');
    c.easy.how.forEach((t) => how.append(el('li', '', t)));
    easy.append(head, el('p', 'onb__easy-title', c.easy.title), how, el('p', 'onb__easy-note', c.easy.note));
    now.append(easy);
  }

  if (stage === 2 && amount > 0) {
    const progress = el('div', 'onb__progress');
    const bar = el('div', 'tasks__bar');
    const fill = el('i');
    fill.style.width = `${Math.min(100, (amount / MIN_DEPOSIT) * 100)}%`;
    bar.append(fill);
    progress.append(el('p', '', `Llevas ${formatNumber(amount)} de ${MIN_DEPOSIT} USDT`), bar);
    now.append(progress);
  }

  const actions = el('div', 'onb__actions');
  const note = el('p', 'onb__note');
  note.setAttribute('role', 'status');
  note.hidden = true;
  const doctor = stage === 1 ? uidDoctor({ pending, open: doctorOpen, recheck: recheck || (() => onbRecheck(note)) }) : null;
  if (stage === 1) {
    actions.append(linkButton(pending === 'not_direct' ? 'Crear cuenta nueva' : `Crear cuenta en ${EXCHANGE_NAME}`, IS_BINGX ? LINKS.bingx : LINKS.lbank, true));
    if (extra) actions.append(...extra(stage));
    else if (pending === 'not_direct') {
      const fix = el('a', 'btn btn--ghost', 'Cambiar mi UID');
      fix.href = '/socios/#tareas';
      actions.append(fix);
    } else actions.append(onbRecheck(note, () => doctor.openDoctor()));
  } else if (stage === 2) {
    actions.append(linkButton(`Depositar en ${EXCHANGE_NAME}`, LINKS['lbank-home'], true), linkButton('Ver cómo se hace', isSafeUrl(guideUrl) ? guideUrl : DEPOSIT_GUIDE_URL));
  } else {
    actions.append(linkButton(TRADE_LABEL, LINKS.trade, true));
  }
  now.append(actions, note);
  if (doctor) now.append(doctor);
  if (c.risk) now.append(el('p', 'onb__risk', c.risk));
  card.append(now);

  const help = el('a', 'onb__help');
  help.href = LINKS.contact;
  help.target = '_blank';
  help.rel = 'noopener';
  const helpText = el('span', '', '¿Dudas? ');
  helpText.append(el('strong', '', 'Habla con Soporte'));
  help.append(icon('i-chat'), helpText);
  card.append(help);
  return card;
}

// Ventajas e Indicadores: el aviso encima de la lista (se quita al depositar).
function setDepositNotice(profile) {
  const content = document.querySelector('[data-dash-content]');
  content?.querySelector('[data-lockbox]')?.remove();
  // Indicadores con el depósito hecho pero sin operar: la guía de la 1.ª operación.
  const needsTrade = PAGE === 'indicadores' && !profile.pending && profile.deposit?.ok !== false && (profile.benefits || []).some((b) => b.category === 'indicador' && b.needsTrade);
  if (!content || (profile.deposit?.ok !== false && !needsTrade)) return;
  const sec = el('section', 'dash-sec dash-sec--tight');
  sec.dataset.lockbox = '';
  const wrap = el('div', 'container');
  wrap.append(
    needsTrade
      ? onboardCard({ stage: 3, what: 'tus indicadores', need: 3 })
      : onboardCard({ stage: profile.pending ? 1 : 2, pending: profile.pending, amount: profile.deposit.amount, guideUrl: profile.depositGuideUrl, what: PAGE === 'indicadores' ? 'tus indicadores' : 'todo', need: PAGE === 'indicadores' ? 3 : 2 })
  );
  sec.append(wrap);
  content.querySelector('.dash-hero')?.after(sec);
}

// El cashback para un socio de BingX: solo para socios de LBANK.
function lbankOnlyBox(page) {
  const box = el('div', 'lockbox lockbox--big lockbox--lbank');
  const badge = el('span', 'lockbox__icon');
  badge.append(icon('i-lock'));
  const body = el('div', 'lockbox__body');
  body.append(
    el('h2', 'lockbox__title', 'El cashback diario es solo para socios de LBANK'),
    el(
      'p',
      'lockbox__text',
      `Lo paga LBANK cada día a las ${cbPayClock()} a quien opera con el enlace de XZ TRADERS. Con tu cuenta de BingX tienes la estrategia, todos los indicadores, las señales, las herramientas de mercado y la academia.`
    )
  );
  const actions = el('div', 'lockbox__actions');
  actions.append(linkButton('Registrarme en LBANK', LINKS.lbank, true));
  const back = el('a', 'link lockbox__tasks', 'Volver a Inicio →');
  back.href = PANEL_URL;
  actions.append(back);
  body.append(actions);
  box.append(badge, body);
  return box;
}

// Las pestañas de DEPOSIT_PAGES sin depósito: solo el aviso.
function applyDepositGate(page) {
  if (LBANK_ONLY_PAGES.includes(page) && session.get() && sessionExchange() === 'bingx') {
    const main = document.querySelector('main');
    const sec = el('section', 'dash-sec lockgate');
    const wrap = el('div', 'container');
    wrap.append(lbankOnlyBox(page));
    sec.append(wrap);
    main.replaceChildren(sec);
    main.setAttribute('aria-busy', 'false');
    currentUid = sessionUid();
    renderUid();
    return true;
  }
  if (!GATED_PAGES[page] || !session.get() || !depositState().locked) return false;
  const main = document.querySelector('main');
  const sec = el('section', 'dash-sec lockgate');
  const wrap = el('div', 'container');
  const st = depositState();
  wrap.append(onboardCard({ stage: st.pending ? 1 : 2, pending: st.pending, amount: st.amount, what: GATED_PAGES[page] }));
  sec.append(wrap);
  main.replaceChildren(sec);
  main.setAttribute('aria-busy', 'false');
  currentUid = sessionUid();
  renderUid();
  return true;
}

/* Socios de BingX (stats.exchange en la sesión): los botones de operar y de
   depositar van a BingX, y el cashback es solo de LBANK
   (src/tiers.js). Se mira una vez, al cargar la página. */
const LBANK_ONLY_PAGES = ['cashback'];
function sessionExchange() {
  try {
    return sessionData()?.stats?.exchange === 'bingx' ? 'bingx' : 'lbank';
  } catch { // sin log: sesión ilegible: LBANK por defecto
    return 'lbank';
  }
}

function sessionUid() {
  const uid = sessionData()?.uid;
  return typeof uid === 'string' ? uid : '';
}

function maskUid(uid) {
  const value = String(uid || '');
  return value.length > 6 ? `${value.slice(0, 3)}****${value.slice(-3)}` : '****';
}

function renderUid() {
  const text = uidVisible ? currentUid : maskUid(currentUid);
  document.querySelectorAll('[data-uid], [data-card-uid]').forEach((n) => (n.textContent = text));
  const label = uidVisible ? 'Ocultar UID' : 'Mostrar UID';
  document.querySelectorAll('[data-uid-toggle]').forEach((button) => {
    button.setAttribute('aria-pressed', String(uidVisible));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.querySelector('use')?.setAttribute('href', uidVisible ? '#i-eye-off' : '#i-eye');
    const span = button.querySelector('[data-uid-toggle-label]');
    if (span) span.textContent = label;
  });
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('[data-uid-toggle]')) return;
  uidVisible = !uidVisible;
  try {
    sessionStorage.setItem(UID_VISIBLE_KEY, uidVisible ? '1' : '0');
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  renderUid();
});

// Nivel de socio (panel y /recompensas/): porcentaje hacia el siguiente, lo
// que falta y, si está en la página, la línea con todos los niveles y lo que
// da cada uno. Por debajo del 10 %, con un decimal (0,3 % y no 0 %).
function renderLevel(profile) {
  const { volume, next } = profile;
  const pct = profile.progress;
  const pctText = pct > 0 && pct < 10 ? (Math.floor(pct * 10) / 10).toLocaleString('es-ES') : String(Math.floor(pct));
  setText('[data-level-pct]', next ? `${pctText} %` : '100 %');
  setText('[data-level-to]', next ? `hacia ${next.name}` : 'Nivel máximo');
  setText('[data-level-left]', next ? `Te faltan ${formatUsdt(next.left)}.` : 'Estás en el nivel más alto.');
  setText('[data-level-total]', `Llevas ${formatUsdt(volume.lifetime)} en total.`);
  const bar = document.querySelector('[data-level-bar]');
  if (bar) setProgress(bar, bar.querySelector('i'), pct);

  const nodes = [...document.querySelectorAll('.track__node')];
  if (!nodes.length) return;
  const current = nodes.findIndex((n) => n.dataset.tier === profile.tier.id);
  const position = next ? (current + pct / 100) / (nodes.length - 1) : 1; // 0 a 1
  nodes.forEach((n, i) => {
    n.classList.toggle('is-done', i < current);
    n.classList.toggle('is-current', i === current);
    // Lo que se gana al llegar a ese nivel (ventajas de la API).
    const list = n.querySelector('.track__perks') || n.appendChild(el('ul', 'track__perks'));
    list.replaceChildren(
      ...profile.benefits.filter((b) => b.tier.id === n.dataset.tier).map((b) => el('li', b.unlocked ? 'is-unlocked' : '', b.title))
    );
  });
  document.querySelector('[data-track-fill]').style.width = `${position * 100}%`;
  document.querySelector('[data-track-bar]').setAttribute('aria-valuenow', String(Math.round(position * 100)));
  // Las medallas están en el centro de columnas iguales: de 50/n % a 100 − 50/n %.
  const edge = 50 / nodes.length;
  document.querySelector('[data-track-you]').style.left = `${edge + position * (100 - 2 * edge)}%`;
  setText('[data-track-you-value]', formatCompact(volume.lifetime));
}

// Inicio: el último perfil pintado.
const home = { profile: null };

// Aviso al subir de nivel desde la última visita.
function renderCelebration(profile) {
  const key = `xz_last_${profile.uid}`;
  let last = null;
  try {
    last = JSON.parse(localStorage.getItem(key));
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  const msgs = [];
  if (last && last.tier && last.tier !== profile.tier.id && TIERS_ORDER(profile).indexOf(profile.tier.id) > TIERS_ORDER(profile).indexOf(last.tier)) {
    const perks = profile.benefits.filter((b) => b.tier.id === profile.tier.id).map((b) => b.title);
    msgs.push([`¡Enhorabuena! Ya eres ${profile.tier.name}`, perks.length ? `Has desbloqueado: ${perks.join(' y ')}.` : 'Sigue así.']);
  }
  try {
    localStorage.setItem(key, JSON.stringify({ tier: profile.tier.id }));
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  const box = document.querySelector('[data-celebrate]');
  box.hidden = !msgs.length;
  if (msgs.length) {
    setText('[data-celebrate-title]', msgs.map((m) => m[0]).join(' · '));
    setText('[data-celebrate-text]', msgs.map((m) => m[1]).join(' '));
  }
}
const TIERS_ORDER = (profile) => profile.tiers.map((t) => t.id);

// Inicio: las tareas de una en una (profile.tasks). La de ahora, destacada y con
// su botón; las hechas, con check; las siguientes, con candado.
function renderTasks(profile) {
  const tasks = profile.tasks || [];
  const sec = document.querySelector('[data-tasks-sec]');
  if (!sec) return;
  const done = tasks.filter((t) => t.done).length;
  sec.hidden = !tasks.length || done === tasks.length;
  if (sec.hidden) return;
  // Desde «Sin verificar» (arriba) u otro enlace a /socios/#tareas: la sección
  // sale después de cargar, así que el navegador no llega solo. Una vez.
  if (location.hash === '#tareas' && !renderTasks.scrolled) {
    renderTasks.scrolled = true;
    requestAnimationFrame(() => sec.scrollIntoView({ block: 'start' }));
  }
  const active = tasks.find((t) => !t.done);
  const box = sec.querySelector('.tasks');
  sec.querySelector('[data-onb]')?.remove();
  const stage = { registro: 1, deposito: 2, operar: 3 }[active.id];
  box.hidden = Boolean(stage);
  if (stage) {
    const wrap = el('div', 'onb-wrap');
    wrap.dataset.onb = '';
    const head = el('header', 'onb-wrap__head');
    head.append(el('p', 'eyebrow', 'Activa tu cuenta de socio'), el('h2', 'dash-title', stage === 3 ? 'Último paso: tu primera operación' : stage === 2 ? 'Te quedan 2 pasos para tenerlo todo' : 'Tres pasos y tienes todo XZ TRADERS'));
    wrap.append(head);
    const card = onboardCard({
      stage,
      pending: profile.pending,
      amount: active.current,
      guideUrl: profile.depositGuideUrl,
      inicio: true,
      extra: () => (profile.pending === 'not_direct' ? [uidFixToggle()] : [onbRecheckInicio(profile), uidFixLink()]),
      doctorOpen: uidNotice?.kind === 'warn',
      recheck: () => onbRecheckInicio(profile),
    });
    if (stage === 1) card.querySelector('.uiddoc').before(...uidFixer(profile));
    wrap.append(card);
    box.after(wrap);
    return;
  }
  setText(
    '[data-tasks-title]',
    active.id === 'registro'
      ? `Verifica tu cuenta de ${EXCHANGE_NAME} para desbloquear todo`
      : active.id === 'deposito'
      ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} para desbloquear todo`
      : `Tu siguiente paso: ${active.title.charAt(0).toLowerCase()}${active.title.slice(1)}`
  );
  setText('[data-tasks-done]', String(done));
  setText('[data-tasks-total]', String(tasks.length));
  document.querySelector('[data-tasks-bar]').style.width = `${(done / tasks.length) * 100}%`;
  const actions = {
    registro: () => [linkButton(`Registrarme en ${EXCHANGE_NAME}`, IS_BINGX ? LINKS.bingx : LINKS.lbank, true), recheckButton(profile), uidFixToggle()],
    deposito: () => [linkButton('Cómo depositar', isSafeUrl(profile.depositGuideUrl) ? profile.depositGuideUrl : DEPOSIT_GUIDE_URL, true), linkButton(`Abrir ${EXCHANGE_NAME}`, LINKS['lbank-home'])],
    default: () => [linkButton(TRADE_LABEL, LINKS.trade, true)],
  };
  document.querySelector('[data-tasks]').replaceChildren(
    ...tasks.map((t, i) => {
      const state = t.done ? 'is-done' : t === active ? 'is-active' : 'is-later';
      // Verificar el UID y depositar, en ámbar, como en el menú.
      const warn = state === 'is-active' && (t.id === 'registro' || t.id === 'deposito');
      const li = el('li', `task ${state}${warn ? ' task--warn' : ''}`);
      const dot = el('span', 'task__dot', t.done || state === 'is-later' ? '' : String(i + 1));
      if (t.done) dot.append(icon('i-check'));
      else if (state === 'is-later') dot.append(icon('i-lock'));
      const body = el('div', 'task__body');
      body.append(el('h3', 'task__title', t.title));
      if (!t.done) body.append(el('p', 'task__text', t.text));
      if (t === active) {
        if (t.target) {
          const money = t.id === 'deposito';
          const progress = el('div', 'task__progress');
          const bar = el('div', 'tasks__bar');
          const fill = el('i');
          fill.style.width = `${Math.min(100, ((t.current || 0) / t.target) * 100)}%`;
          bar.append(fill);
          progress.append(
            el('p', '', money ? `Llevas ${formatNumber(t.current || 0)} de ${formatNumber(t.target)} USDT/USDC` : `Llevas ${compactUsdt(t.current || 0)} de ${compactUsdt(t.target)}`),
            bar
          );
          body.append(progress);
        }
        const row = el('div', 'task__actions');
        row.append(...(actions[t.id] || actions.default)());
        body.append(row);
        if (t.id === 'registro') body.append(...uidFixer(profile));
      }
      li.append(dot, body);
      return li;
    })
  );
}

// Cuenta pendiente (profile.pending): «Comprobar de nuevo» pregunta al exchange
// por el UID ahora mismo, «Cambiar mi UID» lo corrige (/api/cambiar-uid) y,
// si sigue sin salir como socio, el aviso lleva a Soporte. El aviso se guarda
// aquí porque el panel se vuelve a pintar con el perfil nuevo.
let uidNotice = null; // { kind: 'warn' | 'ok', title, text }

function renewPanel(data) {
  saveSession(data.token, data.profile);
  renderDashboard(data.profile);
  keepFresh(data.profile, renderDashboard);
}

const maskedUid = (uid) => (uid.length > 6 ? `${uid.slice(0, 3)}···${uid.slice(-3)}` : uid);

function notPartnerNotice(profile) {
  return {
    kind: 'warn',
    title: `Tu UID ${maskedUid(profile.uid)} aún no aparece como socio`,
    text:
      profile.pending === 'not_direct'
        ? `Es de otro enlace. Si tienes una cuenta con el de XZ TRADERS, cambia aquí el UID.`
        : `Comprueba que es el UID de tu perfil de ${EXCHANGE_NAME}. Si acabas de registrarte, espera unos minutos.`,
  };
}

function recheckButton(profile) {
  const button = el('button', 'btn btn--ghost btn--sm', 'Comprobar de nuevo');
  button.type = 'button';
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Comprobando en ' + EXCHANGE_NAME + '…';
    const data = await requestLogin(profile.uid, { refresh: true });
    if (data.ok && data.token && data.profile) {
      uidNotice = data.profile.pending ? notPartnerNotice(data.profile) : null;
      renewPanel(data);
      return;
    }
    const msg = LOGIN_MESSAGES[data.code] || LOGIN_MESSAGES.unavailable;
    uidNotice = { kind: 'warn', title: msg.title, text: msg.text };
    renderTasks(profile);
  });
  return button;
}

// Inicio: «Ya me he registrado» con el aviso y el formulario del UID.
function onbRecheckInicio(profile) {
  const b = recheckButton(profile);
  b.className = 'btn btn--ghost';
  b.textContent = 'Ya me he registrado';
  return b;
}

// «¿Tu UID está mal?», como enlace pequeño (abre el formulario).
function uidFixLink() {
  const b = uidFixToggle();
  b.className = 'onb__link';
  b.textContent = '¿Tu UID está mal? Cámbialo';
  return b;
}

function uidFixToggle() {
  const button = el('button', 'btn btn--ghost btn--sm', 'Cambiar mi UID');
  button.type = 'button';
  button.addEventListener('click', () => {
    const form = document.querySelector('[data-uidfix]');
    if (!form) return;
    form.hidden = !form.hidden;
    if (!form.hidden) form.querySelector('input')?.focus();
  });
  return button;
}

// Aviso (con Soporte) y formulario para corregir el UID.
function uidFixer(profile) {
  const out = [];
  if (uidNotice) {
    const box = el('div', `uidfix__notice uidfix__notice--${uidNotice.kind}`);
    box.setAttribute('role', 'status');
    box.append(icon(uidNotice.kind === 'ok' ? 'i-check' : 'i-alert'));
    const text = el('div', '');
    text.append(el('strong', '', uidNotice.title), el('p', '', uidNotice.text));
    if (uidNotice.kind === 'warn') {
      const help = el('a', 'link uidfix__support', 'Escribir a Soporte');
      help.href = LINKS.contact;
      help.target = '_blank';
      help.rel = 'noopener';
      text.append(help);
    }
    box.append(text);
    out.push(box);
  }

  out.push(uidForm({
    onSaved(data, changed) {
      uidNotice = data.profile.pending ? notPartnerNotice(data.profile) : null;
      // Otro exchange: la página se vuelve a cargar con los enlaces de ese exchange.
      if (changed) {
        saveSession(data.token, data.profile);
        window.location.reload();
        return;
      }
      renewPanel(data);
    },
  }));
  return out;
}

// Formulario para corregir el UID (/api/cambiar-uid). onSaved(data, changed):
// changed = true si ha cambiado de exchange.
function uidForm({ onSaved, open = false, label: labelText = 'Tu UID correcto' }) {
  const form = el('form', 'uidfix');
  if (!open) form.dataset.uidfix = '';
  form.noValidate = true;
  form.hidden = !open;
  const exchange = sessionExchange() === 'bingx' ? 'bingx' : 'lbank';
  const label = el('label', 'uidfix__label', labelText);
  const inputId = `uidfix-${++uidFormSeq}`;
  label.htmlFor = inputId;
  const row = el('div', 'uidfix__row');
  const select = el('select', 'uidfix__ex');
  select.setAttribute('aria-label', 'Exchange');
  for (const [value, name] of [['lbank', 'LBANK'], ['bingx', 'BingX']]) {
    const option = el('option', '', name);
    option.value = value;
    option.selected = value === exchange;
    select.append(option);
  }
  const input = el('input', 'uidfix__input');
  input.id = inputId;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = 40;
  const hint = () => (input.placeholder = select.value === 'bingx' ? 'Solo números, p. ej. 123456789' : 'Empieza por LBA, p. ej. LBA3232332');
  hint();
  select.addEventListener('change', hint);
  const save = el('button', 'btn btn--sm', 'Guardar y comprobar');
  save.type = 'submit';
  row.append(select, input, save);
  const small = el('p', 'uidfix__hint', 'Lo encuentras en tu perfil del exchange. Lo comprobamos al momento.');
  const error = el('p', 'uidfix__error');
  error.hidden = true;
  form.append(label, row, small, error);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const uid = input.value.trim();
    if (!uid) return input.focus();
    save.disabled = true;
    save.textContent = 'Comprobando…';
    error.hidden = true;
    let data;
    try {
      const response = await fetch(API.cambiarUid, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.get()}` },
        body: JSON.stringify({ uid, exchange: select.value }),
      });
      data = await response.json().catch(() => null);
      if (!data || typeof data.ok !== 'boolean') data = { ok: false, code: response.status === 429 ? 'rate_limited' : 'unavailable' };
    } catch (err) {
      logWeb('api', err);
      data = { ok: false, code: 'unavailable' };
    }
    if (data.ok && data.token && data.profile) {
      save.disabled = false;
      save.textContent = 'Guardar y comprobar';
      onSaved(data, select.value !== exchange);
      return;
    }
    const msg = data.code === 'uid_locked'
      ? { title: 'Tu UID ya está verificado', text: 'Para cambiarlo, escribe a Soporte.' }
      : LOGIN_MESSAGES[data.code] || LOGIN_MESSAGES.unavailable;
    error.textContent = `${msg.title}. ${msg.text}`;
    error.hidden = false;
    save.disabled = false;
    save.textContent = 'Guardar y comprobar';
  });
  return form;
}

/* «¿No te detectamos?»: preguntas de sí o no para encontrar por qué el UID
   aún no sale como socio (paso 1). Cada «no» lleva a su arreglo: crear la
   cuenta con nuestro enlace, corregir el UID aquí mismo, esperar unos minutos
   o escribir a Soporte. Sale en el Inicio y en las páginas bloqueadas; se abre
   solo si «Ya me he registrado» no lo encuentra. */
function uidDoctor({ pending, open = false, recheck }) {
  const ex = EXCHANGE_NAME;
  const direct = pending === 'not_direct';
  const box = el('div', 'uiddoc');
  const toggle = el('button', 'uiddoc__toggle');
  toggle.type = 'button';
  toggle.append(icon('i-alert'), el('span', '', direct ? '¿Qué hago ahora? Te guiamos' : '¿No te detectamos? Encuentra el fallo'), el('b', 'uiddoc__chev', '›'));
  const body = el('div', 'uiddoc__body');
  box.append(toggle, body);
  const total = direct ? 1 : 3;
  const done = [];

  const btn = (text, cls, fn) => {
    const b = el('button', `btn ${cls} btn--sm`, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const support = (primary = false) => linkButton('Escribir a Soporte', LINKS.contact, primary);
  const trail = () => {
    if (!done.length) return null;
    const ul = el('ul', 'uiddoc__done');
    done.forEach((t) => {
      const li = el('li', '');
      li.append(icon('i-check'), el('span', '', t));
      ul.append(li);
    });
    return ul;
  };
  const show = (...nodes) => {
    const step = el('div', 'uiddoc__step');
    step.append(...nodes.filter(Boolean));
    body.replaceChildren(step);
  };
  const restart = () => {
    const b = el('button', 'onb__link uiddoc__again', 'Empezar de nuevo');
    b.type = 'button';
    b.addEventListener('click', () => {
      done.length = 0;
      first();
    });
    return b;
  };
  const question = (n, q, hint, extra, yes, no, onYes, onNo) => {
    const row = el('div', 'uiddoc__answers');
    row.append(btn(yes, '', onYes), btn(no, 'btn--ghost', onNo));
    show(trail(), el('p', 'uiddoc__count', `Pregunta ${n} de ${total}`), el('h3', 'uiddoc__q', q), hint && el('p', 'uiddoc__hint', hint), extra, row);
  };
  const result = (kind, title, text, ...actions) => {
    const r = el('div', `uiddoc__result uiddoc__result--${kind}`);
    r.append(el('strong', '', title), el('p', '', text));
    const forms = actions.filter((n) => n?.tagName === 'FORM');
    const row = el('div', 'uiddoc__answers');
    row.append(...actions.filter((n) => n && n.tagName !== 'FORM'));
    show(trail(), r, ...forms, row.childNodes.length ? row : null, restart());
    forms[0]?.querySelector('input')?.focus({ preventScroll: true });
  };
  const fixForm = (labelText) =>
    uidForm({
      open: true,
      label: labelText,
      onSaved(data, changed) {
        saveSession(data.token, data.profile);
        if (PAGE === 'panel' && !changed) {
          uidNotice = data.profile.pending ? notPartnerNotice(data.profile) : null;
          renewPanel(data);
          return;
        }
        if (!data.profile.pending || changed) return window.location.reload();
        done.length = 0;
        result('warn', `Guardado, pero ${maskedUid(data.profile.uid)} tampoco sale como socio`, data.profile.pending === 'not_direct' ? 'Esa cuenta también es de otro enlace. Crea una con el nuestro.' : 'Revisa las preguntas otra vez o escribe a Soporte.', support(true));
      },
    });
  const createBtn = (text) => linkButton(text, IS_BINGX ? LINKS.bingx : LINKS.lbank, true);
  const haveIt = () => btn('Ya la tengo: poner su UID', 'btn--ghost', () => result('uid', 'Pon el UID de la cuenta nueva', `Cópialo de su perfil de ${ex}.`, fixForm('UID de la cuenta nueva')));

  function first() {
    if (direct) {
      return question(1, `¿Tienes otra cuenta de ${ex} creada con nuestro enlace?`, `La de este UID es del enlace de otra persona, así que no cuenta.`, null, 'Sí, tengo otra', 'No', () => {
        done.push('Tienes una cuenta con nuestro enlace');
        result('uid', 'Pon aquí el UID de esa cuenta', `Cópialo de su perfil de ${ex}.`, fixForm('UID de tu cuenta con nuestro enlace'));
      }, () => result('fix', 'Crea una cuenta nueva con nuestro enlace', `Con otro email. Es gratis y tardas 2 minutos. Luego pon aquí su UID.`, createBtn('Crear cuenta nueva'), haveIt()));
    }
    question(1, `¿Creaste tu cuenta de ${ex} con nuestro botón «Crear cuenta»?`, 'Si ya tenías cuenta, o te registraste desde la app o con otro enlace, no cuenta.', null, 'Sí, con vuestro enlace', 'No / no estoy seguro', () => {
      done.push('Cuenta creada con nuestro enlace');
      second();
    }, () => result('fix', 'Aquí está el fallo: el enlace', `Solo cuentan las cuentas creadas con el enlace de XZ TRADERS. Crea una nueva (con otro email) y pon aquí su UID.`, createBtn('Crear cuenta con nuestro enlace'), haveIt()));
  }
  function second() {
    const uid = el('p', 'uiddoc__uid', sessionUid() || '—');
    question(2, '¿Tu UID es exactamente este?', `Compáralo con el de ${ex}: Perfil → UID. Mejor cópialo que escribirlo a mano.`, uid, 'Sí, es el mismo', 'No, es distinto', () => {
      done.push('UID correcto');
      third();
    }, () => result('uid', 'Aquí está el fallo: el UID', `Pégalo tal cual sale en tu perfil de ${ex}.`, fixForm('Tu UID correcto')));
  }
  function third() {
    question(3, '¿Te registraste hace menos de 10 minutos?', `${ex} tarda unos minutos en avisarnos de las cuentas nuevas.`, null, 'Sí, hace poco', 'No, hace más', () => result('wait', 'Todo bien: solo falta esperar', 'Vuelve a probar en 10 minutos. Se activa solo.', recheck()), () => {
      done.push(`Registrado hace más de 10 minutos`);
      result('support', 'Lo revisamos contigo', 'Escríbenos con tu UID y lo miramos en persona.', support(true));
    });
  }

  const setOpen = (v) => {
    body.hidden = !v;
    toggle.setAttribute('aria-expanded', String(v));
    box.classList.toggle('is-open', v);
  };
  toggle.addEventListener('click', () => setOpen(body.hidden));
  box.openDoctor = () => {
    done.length = 0;
    first();
    setOpen(true);
    box.scrollIntoView({ behavior: REDUCE_MOTION ? 'auto' : 'smooth', block: 'nearest' });
  };
  first();
  setOpen(open);
  return box;
}

// Inicio: el siguiente nivel, debajo del nivel actual.
function renderHeroLevel(profile) {
  const box = document.querySelector('[data-hero-level]');
  if (!box) return;
  const bar = box.querySelector('.progress__bar');
  const next = profile.next;
  setProgress(bar, bar.querySelector('i'), next ? profile.progress : 100);
  if (!next) return setText('[data-hero-next]', 'Has llegado al nivel más alto de XZ TRADERS.');
  const perks = profile.benefits.filter((b) => b.tier.id === next.id && !b.lbankOnly).map((b) => b.title);
  setText('[data-hero-next]', `Te faltan ${compactUsdt(next.left)} para ${next.name}${perks.length ? ` · ${perks.join(' y ')}` : ''}`);
}

// Inicio: una ventaja en una fila (icono, nombre y botón).
function perkRow(b) {
  const row = el('div', `tool-row${b.unlocked ? ' is-open' : ''}`);
  const badge = el('span', 'tool-row__icon');
  badge.append(icon(b.unlocked ? PERK_ICONS[b.id] || 'i-sparkles' : 'i-lock'));
  const name = el('span', 'tool-row__name', b.title);
  row.append(badge, name);
  // Etiqueta corta: «Abrir» (o la del botón si es breve, como «Reservar plaza»).
  if (b.unlocked && b.id === 'grupo-vip') row.append(pageButton('Cómo entrar', VIP_PAGE, false));
  else if (b.unlocked && isSafeUrl(b.url)) row.append(linkButton(b.cta && b.cta.length <= 14 && !b.cta.startsWith('Abrir') ? b.cta : 'Abrir', b.url, false));
  else if (b.unlocked && b.demo) row.append(el('small', 'tool-row__lock', 'Demo'));
  else if (b.unlocked && b.hidden) row.append(el('small', 'tool-row__lock', 'Desbloqueado'));
  else if (b.lbankOnly) row.append(el('small', 'tool-row__lock', 'Solo LBANK'));
  else if (b.needsDeposit) row.append(el('small', 'tool-row__lock', `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS}`));
  else if (b.needsTrade) row.append(el('small', 'tool-row__lock', 'Haz 1 operación'));
  return row;
}

// Inicio: nivel, siguiente objetivo, formas de ganar, ventajas y comunidad.
/* Inicio: resumen de la actividad (volumen del mes con su línea, cuatro
   cifras clave, volumen diario y objetivos del mes), con profile.volume. */
const DAY = 86_400_000;
// 104.214.026 → 104,2M USDT; 1.528.612.132 → 1.528,6M USDT.
const formatVol = (n) => (n >= 1e6 ? `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' }).format(n / 1e6)}M USDT` : formatUsdt(n));
// Techo redondo para el eje: 4.916.853 → 5M; 13.811 → 15K.
// Con cuántas divisiones, para que cada raya caiga en un número redondo (5M → 1M, 2M, …).
function niceMax(v) {
  if (v <= 0) return { max: 1, steps: 4 };
  const p = 10 ** Math.floor(Math.log10(v));
  const [m, steps] = [[1, 5], [1.5, 3], [2, 4], [2.5, 5], [3, 3], [4, 4], [5, 5], [6, 3], [8, 4], [10, 5]].find(([m]) => m * p >= v);
  return { max: m * p, steps };
}

// Volumen de cada día del mes: el eje X es el mes entero y la línea llega hasta hoy.
function renderDailyChart(svg, days, elapsed, monthStart) {
  const W = 640;
  const H = 240;
  const L = 56;
  const R = 10;
  const T = 12;
  const B = 28;
  const values = days.slice(0, elapsed);
  const { max, steps } = niceMax(Math.max(...values, 0));
  const x = (i) => L + (days.length > 1 ? (i / (days.length - 1)) * (W - L - R) : 0);
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const nodes = [];
  const grad = svgEl('linearGradient', { id: 'daily-grad', x1: 0, y1: 0, x2: 0, y2: 1 });
  grad.append(svgEl('stop', { offset: 0, 'stop-color': '#8b7bff', 'stop-opacity': 0.32 }), svgEl('stop', { offset: 1, 'stop-color': '#8b7bff', 'stop-opacity': 0 }));
  const defs = svgEl('defs');
  defs.append(grad);
  nodes.push(defs);
  for (let k = 0; k <= steps; k++) {
    const v = (max / steps) * k;
    nodes.push(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'chart-card__grid' }));
    const t = svgEl('text', { x: L - 10, y: y(v) + 4, class: 'chart-card__axis', 'text-anchor': 'end' });
    t.textContent = v ? formatCompact(v) : '0';
    nodes.push(t);
  }
  const month = MONTHS[lbankDate(monthStart).getUTCMonth()].slice(0, 3);
  for (let i = 0; i < days.length; i += 5) {
    const t = svgEl('text', { x: x(i), y: H - 8, class: 'chart-card__axis', 'text-anchor': !i ? 'start' : i === days.length - 1 ? 'end' : 'middle' });
    t.textContent = `${i + 1} ${month}`;
    nodes.push(t);
  }
  if (values.length) {
    const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const last = values.length - 1;
    nodes.push(svgEl('path', { d: `${line} L${x(last).toFixed(1)} ${y(0)} L${x(0)} ${y(0)} Z`, fill: 'url(#daily-grad)' }));
    nodes.push(svgEl('path', { d: line, class: 'chart-card__line' }));
    nodes.push(svgEl('circle', { cx: x(last), cy: y(values[last]), r: 4, class: 'chart-card__dot' }));
    // Al pasar el ratón por un día, su volumen.
    values.forEach((v, i) => {
      const hit = svgEl('rect', { x: x(i) - (W - L - R) / days.length / 2, y: T, width: (W - L - R) / days.length, height: H - T - B, class: 'chart-card__hit' });
      const tip = svgEl('title');
      tip.textContent = `${i + 1} de ${MONTHS[lbankDate(monthStart).getUTCMonth()]}: ${formatUsdt(v)}`;
      hit.append(tip);
      nodes.push(hit);
    });
  }
  svg.replaceChildren(...nodes);
}

// Volumen por semana del mes, de 7 en 7 días (1–7, 8–14, …), en barras.
function renderWeekChart(svg, days, elapsed, monthStart) {
  const W = 480;
  const H = 260;
  const L = 52;
  const R = 8;
  const T = 12;
  const B = 30;
  const weeks = [];
  for (let d = 0; d < days.length; d += 7) {
    weeks.push({ from: d + 1, to: Math.min(d + 7, days.length), v: days.slice(d, Math.min(d + 7, elapsed)).reduce((a, b) => a + (b || 0), 0), future: d >= elapsed });
  }
  const { max, steps } = niceMax(Math.max(...weeks.map((w) => w.v), 0));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const slot = (W - L - R) / weeks.length;
  const nodes = [];
  for (let k = 0; k <= steps; k++) {
    const v = (max / steps) * k;
    nodes.push(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'chart-card__grid' }));
    const t = svgEl('text', { x: L - 10, y: y(v) + 4, class: 'chart-card__axis', 'text-anchor': 'end' });
    t.textContent = v ? formatCompact(v) : '0';
    nodes.push(t);
  }
  weeks.forEach((w, i) => {
    const bw = Math.min(46, slot * 0.6);
    const x = L + slot * i + (slot - bw) / 2;
    const top = y(w.v);
    if (w.v > 0) {
      const bar = svgEl('rect', { x, y: top, width: bw, height: Math.max(y(0) - top, 1), rx: 4, class: `chart-card__bar${i === weeks.length - 1 || weeks[i + 1]?.future ? ' is-now' : ''}` });
      const tip = svgEl('title');
      tip.textContent = `${w.from}–${w.to} de ${MONTHS[lbankDate(monthStart).getUTCMonth()]}: ${formatUsdt(w.v)}`;
      bar.append(tip);
      nodes.push(bar);
    }
    const t = svgEl('text', { x: x + bw / 2, y: H - 9, class: 'chart-card__axis', 'text-anchor': 'middle' });
    t.textContent = `${w.from}–${w.to}`;
    nodes.push(t);
  });
  svg.replaceChildren(...nodes);
}

function renderStats(profile) {
  const sec = document.querySelector('[data-stats-sec]');
  const v = profile.volume;
  if (!sec || !v) return;
  const days = Array.isArray(v.monthDays) && v.monthDays.length ? v.monthDays : [v.month || 0];
  const ref = profile.checkedAt || Date.now();
  const elapsed = Math.max(1, Math.min(days.length, Math.floor((ref - v.monthStart) / DAY) + 1));
  const upto = days.slice(0, elapsed);

  // Fecha de hoy en la cabecera: «martes, 22 de diciembre de 2026».
  setText('[data-today]', new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase()));

  setVol('[data-kpi-month]', v.month || 0);
  setText('[data-kpi-month-note]', `Mes pasado: ${formatVol(v.previousMonth || 0)}`);
  setVol('[data-kpi-week]', v.week || 0);
  setVol('[data-kpi-total]', v.lifetime || 0);
  if (profile.since) {
    const d = lbankDate(profile.since);
    setText('[data-kpi-total-note]', `Desde ${MONTHS[d.getUTCMonth()]} de ${d.getUTCFullYear()}`);
  }
  const active = upto.filter((x) => x > 0).length;
  document.querySelectorAll('[data-kpi-days]').forEach((node) => countUp(node, active, (x, v) => (x.textContent = String(v))));
  setText('[data-kpi-days-note]', `de ${elapsed} ${elapsed === 1 ? 'día' : 'días'} este mes`);

  renderDailyChart(sec.querySelector('[data-stat-chart]'), days, elapsed, v.monthStart);
  renderWeekChart(sec.querySelector('[data-stat-weeks]'), days, elapsed, v.monthStart);

  // Resumen de la cuenta, en filas: etiqueta a la izquierda y dato a la derecha.
  const rows = [];
  if (profile.since) {
    const d = lbankDate(profile.since);
    rows.push(['i-calendar', 'Socio desde', `${MONTHS[d.getUTCMonth()]} de ${d.getUTCFullYear()}`]);
  }
  rows.push(['i-card', 'Exchange', profile.exchangeName || EXCHANGE_NAME]);
  const depositOk = profile.deposit?.ok !== false;
  rows.push(['i-shield', 'Depósito mínimo', depositOk ? 'Hecho' : 'Pendiente', depositOk ? 'is-ok' : 'is-wait']);
  rows.push(['i-rank', 'Siguiente nivel', profile.next ? `${profile.next.name} · ${profile.progress} %` : 'Nivel máximo']);
  sec.querySelector('[data-stat-summary]').replaceChildren(
    ...rows.map(([ic, label, value, pill]) => {
      const li = el('li', 'summary__row');
      const name = el('span', 'summary__label');
      name.append(icon(ic), el('span', '', label));
      li.append(name, el(pill ? 'span' : 'strong', pill ? `summary__pill ${pill}` : 'summary__value', value));
      return li;
    })
  );
  sec.hidden = false;
}

function renderDashboard(profile) {
  home.profile = profile;
  renderHomeCashback(profile);
  const unlocked = profile.benefits.filter((b) => b.unlocked);

  // Cabecera y tarjeta
  currentUid = profile.uid;
  renderUid();
  // Rango con división (Plata III); sin volumen, «Sin rango».
  const rankName = rkRankOk(profile.rango) ? profile.rango.nombre : 'Sin rango';
  setText('[data-card-tier]', rankName.toUpperCase());
  document.querySelectorAll('[data-card-tier]').forEach((t) => (t.dataset.metal = profile.tier.id));
  setText('[data-tier-name]', rankName);
  paintRankLine(document.querySelector('[data-home-rank]'), profile.rango, true);
  setText(
    '[data-tier-lead]',
    profile.pending
      ? `Tu cuenta está creada. Falta verificar tu UID de ${EXCHANGE_NAME} como socio de XZ TRADERS para desbloquear tus indicadores y herramientas.`
      : profile.deposit?.ok === false
      ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} para desbloquear tus indicadores y herramientas.`
      : profile.exchange === 'bingx'
      ? 'Socio de BingX: tienes todos los indicadores, el gráfico con señales y la academia.'
      : (TIER_LEADS[profile.tier.id] || '').split(/(?<=\.) /)[0]
  );
  document.querySelectorAll('[data-medal]').forEach((m) => setMedal(m, profile.tier.id));
  renderHeroLevel(profile);
  renderStats(profile);
  document.querySelector('[data-card-perks]').replaceChildren(
    ...(unlocked.length ? unlocked.slice(0, 3) : profile.benefits.slice(0, 1)).map((b) => el('span', '', b.title.split(' ')[0]))
  );
  if (profile.since) {
    const d = lbankDate(profile.since);
    setText('[data-card-since]', `${String(d.getUTCMonth() + 1).padStart(2, '0')} · ${d.getUTCFullYear()}`);
    setText('[data-member-since]', `Socio desde ${MONTHS[d.getUTCMonth()]} de ${d.getUTCFullYear()}`);
  }
  const checked = profile.checkedAt ? new Date(profile.checkedAt) : null;
  setText(
    '[data-checked]',
    profile.master
      ? 'Cuenta master: todo desbloqueado.'
      : profile.demo
      ? 'Cuenta de demostración: datos de ejemplo.'
      : checked
      ? `Datos de ${EXCHANGE_NAME} de las ${checked.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} · se actualiza cada 5 min.${profile.volume.complete ? '' : ' Cargando tu historial…'}`
      : ''
  );

  // Tareas y, sin el depósito mínimo, todo bloqueado.
  const noDeposit = profile.deposit?.ok === false;
  renderTasks(profile);
  document.querySelectorAll('[data-needs-deposit]').forEach((n) => (n.hidden = noDeposit || profile.exchange === 'bingx'));

  renderCelebration(profile);

  // Tus herramientas: lo que ya tiene (o tendría con el depósito o su primera
  // operación). Los indicadores bloqueados van juntos en una sola fila.
  const shown = profile.benefits.filter((b) => b.unlocked || b.needsDeposit || b.needsTrade);
  const lockedInd = shown.filter((b) => b.category === 'indicador' && !b.unlocked);
  const rows = shown.filter((b) => !lockedInd.includes(b) || b === lockedInd[0]).map((b) =>
    b === lockedInd[0] && lockedInd.length > 1
      ? { id: 'indicadores', title: `${lockedInd.length} indicadores XZ TRADERS`, needsDeposit: b.needsDeposit, needsTrade: b.needsTrade }
      : b
  );
  document.querySelector('[data-perks-unlocked]').replaceChildren(...rows.map(perkRow));
  // Socio de BingX: sin la franja de comunidad.
  document.querySelectorAll('[data-lbank-only]').forEach((n) => (n.hidden = profile.exchange === 'bingx'));
  // El siguiente desbloqueo ya sale debajo del nivel: aquí solo el aviso del depósito.
  setText(
    '[data-next-unlock]',
    noDeposit
      ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} para desbloquear tus herramientas.`
      : profile.benefits.some((b) => b.needsTrade)
      ? `Haz tu primera operación de futuros en ${EXCHANGE_NAME} y se desbloquean todos los indicadores.`
      : ''
  );
  // «Grupo VIP»: a la página con los pasos del bot (sin depósito, a las tareas).
  document.querySelectorAll('[data-vip-link]').forEach((a) => {
    a.href = noDeposit ? '#tareas' : VIP_PAGE;
    a.removeAttribute('target');
    a.removeAttribute('rel');
  });

  document.querySelector('[data-dash-loading]').hidden = true;
  document.querySelector('[data-dash-content]').hidden = false;
  document.getElementById('top').setAttribute('aria-busy', 'false');
}

// Sesión que la API ya no acepta. Si era de las antiguas (solo con el UID, sin
// cuenta de email), /acceso/ abre en «Crear cuenta» con el aviso.
let accessUrl = '/acceso/';
function dropSession() {
  const data = sessionData();
  if (data && !data.acc && !data.demo) accessUrl = '/acceso/?motivo=registro';
  session.clear();
}

// Panel de la sesión (GET /api/me). Sin sesión válida devuelve null y la borra.
async function fetchProfile() {
  const token = session.get();
  if (!token) return null;
  const cached = cachedProfile();
  if (cached) return cached;
  const response = await fetch(API.me, { headers: { Authorization: `Bearer ${token}` } });
  const data = await response.json();
  if (data?.ok && data.profile) {
    dataCache.set('me', { token, profile: data.profile });
    return data.profile;
  }
  dropSession();
  return null;
}

// ---------- Liquidaciones: datos públicos de OKX (futuros perpetuos) ----------
// Al abrir, las de la última hora de las monedas principales (REST); después, en
// directo todas las de futuros perpetuos (WebSocket). El importe en dólares sale
// del tamaño del contrato de cada instrumento.
const OKX_API = 'https://www.okx.com/api/v5/public';
const OKX_WS = 'wss://ws.okx.com/ws/v5/public';
const LIQ_COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'SUI', 'BNB', 'ADA'];
const LIQ_WINDOW = 3_600_000;
const LIQ_BIG = 100_000;
const LIQ_MIN = 50;
const liq = { items: [], seen: new Set(), contracts: {}, filter: 'all', frame: 0, firstLive: Infinity };

const usdShort = (n) => `${formatCompact(n)} $`;
const pricePrecision = (n) => (n >= 1000 ? 1 : n >= 1 ? 2 : n >= 0.01 ? 5 : Math.min(10, Math.ceil(-Math.log10(n)) + 3));
const formatPrice = (n) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: pricePrecision(n), useGrouping: 'always' }).format(n);

function liqAdd(instId, details, live) {
  const c = liq.contracts[instId];
  if (!c) return;
  for (const d of details || []) {
    const id = `${instId}:${d.ts}:${d.sz}:${d.bkPx}`;
    if (liq.seen.has(id)) continue;
    liq.seen.add(id);
    const price = Number(d.bkPx);
    const size = Number(d.sz);
    const usd = c.inverse ? size * c.value : size * c.value * price;
    if (!(usd >= LIQ_MIN)) continue; // menos es ruido
    // Se liquida un long con una venta forzada y un short con una compra.
    liq.items.push({ id, coin: instId.split('-')[0], ts: Number(d.ts), long: d.side === 'sell', price, usd, live });
  }
  cancelAnimationFrame(liq.frame);
  liq.frame = requestAnimationFrame(renderLiquidations);
}

function renderLiquidations() {
  const now = Date.now();
  liq.items = liq.items.filter((x) => now - x.ts < LIQ_WINDOW).sort((a, b) => b.ts - a.ts);
  if (liq.seen.size > 20_000) liq.seen = new Set(liq.items.map((x) => x.id));
  const long = liq.items.filter((x) => x.long).reduce((a, x) => a + x.usd, 0);
  const short = liq.items.filter((x) => !x.long).reduce((a, x) => a + x.usd, 0);
  const total = long + short;
  const max = liq.items.reduce((m, x) => (x.usd > (m?.usd || 0) ? x : m), null);
  setText('[data-lq-total]', usdShort(total));
  setText('[data-lq-count]', `${formatNumber(liq.items.length)} liquidaciones`);
  setText('[data-lq-long]', usdShort(long));
  setText('[data-lq-short]', usdShort(short));
  setText('[data-lq-long-pct]', total ? `${Math.round((long / total) * 100)} % del total` : '');
  setText('[data-lq-short-pct]', total ? `${Math.round((short / total) * 100)} % del total` : '');
  setText('[data-lq-max]', max ? usdShort(max.usd) : '—');
  setText('[data-lq-max-text]', max ? `${max.coin} · ${max.long ? 'long' : 'short'} a ${formatPrice(max.price)}` : '');
  const bar = document.querySelector('[data-lq-bar]');
  if (bar) bar.style.width = `${total ? (long / total) * 100 : 50}%`;

  // En directo: las últimas, con el filtro elegido.
  const shown = liq.items.filter((x) => (liq.filter === 'all' ? true : liq.filter === 'big' ? x.usd >= 10_000 : x.coin === liq.filter)).slice(0, 60);
  document.querySelector('[data-lq-feed]').replaceChildren(
    ...shown.map((x) => {
      const li = el('li', `liq-row ${x.long ? 'is-long' : 'is-short'}${x.usd >= LIQ_BIG ? ' is-big' : ''}${x.live && now - x.ts < 4000 ? ' is-new' : ''}`);
      li.append(
        el('time', 'liq-row__time', new Date(x.ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })),
        el('strong', 'liq-row__coin', x.coin),
        el('span', 'liq-row__side', x.long ? 'Long liquidado' : 'Short liquidado'),
        el('span', 'liq-row__price', formatPrice(x.price)),
        el('strong', 'liq-row__usd', usdShort(x.usd))
      );
      return li;
    })
  );
  const empty = document.querySelector('[data-lq-empty]');
  empty.hidden = shown.length > 0;
  if (!shown.length) empty.textContent = liq.items.length ? 'Nada con este filtro en la última hora.' : 'Sin liquidaciones en la última hora.';

  // Por moneda: longs y shorts de la última hora.
  const byCoin = new Map();
  for (const x of liq.items) {
    const c = byCoin.get(x.coin) || { long: 0, short: 0 };
    c[x.long ? 'long' : 'short'] += x.usd;
    byCoin.set(x.coin, c);
  }
  const coins = [...byCoin.entries()].sort((a, b) => b[1].long + b[1].short - (a[1].long + a[1].short)).slice(0, 8);
  const top = coins.length ? coins[0][1].long + coins[0][1].short : 1;
  document.querySelector('[data-lq-coins]').replaceChildren(
    ...coins.map(([coin, c]) => {
      const li = el('li', 'liq-coin');
      const bars = el('span', 'liq-coin__bars');
      const l = el('i', 'is-long');
      l.style.width = `${(c.long / top) * 100}%`;
      const sh = el('i', 'is-short');
      sh.style.width = `${(c.short / top) * 100}%`;
      bars.append(l, sh);
      li.append(el('strong', '', coin), bars, el('span', 'liq-coin__usd', usdShort(c.long + c.short)));
      li.title = `Longs ${usdShort(c.long)} · Shorts ${usdShort(c.short)}`;
      return li;
    })
  );
}

function liqStatus(text, state) {
  setText('[data-lq-status]', text);
  document.querySelector('[data-lq-dot]')?.setAttribute('data-state', state);
}

function liqConnect(tries = 0) {
  let ws;
  try {
    ws = new WebSocket(OKX_WS);
  } catch { // sin log: navegador sin WebSocket: se dice en pantalla
    return liqStatus('No se puede conectar en directo: se muestran los datos de la última hora.', 'off');
  }
  let ping = 0;
  ws.onopen = () => {
    tries = 0;
    ws.send(JSON.stringify({ op: 'subscribe', args: [{ channel: 'liquidation-orders', instType: 'SWAP' }] }));
    liqStatus('En directo', 'on');
    ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 25_000);
  };
  ws.onmessage = (event) => {
    if (event.data === 'pong') return;
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch { // sin log: mensaje de OKX ilegible: se ignora
      return;
    }
    for (const d of msg.data || []) liqAdd(d.instId, d.details, true);
  };
  ws.onclose = () => {
    clearInterval(ping);
    liqStatus('Reconectando…', 'wait');
    setTimeout(() => liqConnect(tries + 1), Math.min(30_000, 2000 * 2 ** tries));
  };
  ws.onerror = () => ws.close();
}

async function initLiquidations() {
  if (!document.querySelector('[data-lq-feed]')) return;
  document.querySelector('[data-lq-filters]').addEventListener('click', (event) => {
    const button = event.target.closest('[data-lq-filter]');
    if (!button) return;
    liq.filter = button.dataset.lqFilter;
    document.querySelectorAll('[data-lq-filter]').forEach((b) => b.classList.toggle('is-on', b === button));
    renderLiquidations();
  });
  // Mapa de liquidaciones (uno de los indicadores): el enlace si ya lo tiene.
  fetchProfile()
    .then((profile) => {
      const perk = profile?.benefits?.find((b) => b.id === 'mapa-liquidaciones');
      const link = document.querySelector('[data-lq-map]');
      if (perk?.unlocked && isSafeUrl(perk.url)) {
        link.href = perk.url;
        link.target = '_blank';
        link.rel = 'noopener';
        setText('[data-lq-map-text]', 'Ya es tuyo: ábrelo en TradingView y mira dónde se acumulan las liquidaciones.');
      }
    })
    .catch((err) => logWeb('mapa de liquidaciones', err));
  try {
    const instruments = await (await fetch(`${OKX_API}/instruments?instType=SWAP`)).json();
    for (const i of instruments.data || []) {
      liq.contracts[i.instId] = { value: Number(i.ctVal) * (Number(i.ctMult) || 1), inverse: i.ctType === 'inverse' };
    }
    await Promise.all(
      LIQ_COINS.map(async (coin) => {
        const r = await (await fetch(`${OKX_API}/liquidation-orders?instType=SWAP&instFamily=${coin}-USDT&state=filled&limit=100`)).json();
        for (const d of r.data || []) liqAdd(d.instId, d.details, false);
      })
    );
    renderLiquidations();
    liqConnect();
  } catch (err) {
    logWeb('liquidaciones', err);
    liqStatus('No hemos podido cargar las liquidaciones. Inténtalo en unos minutos.', 'off');
    setText('[data-lq-empty]', 'No hemos podido cargar las liquidaciones.');
  }
  // Cada minuto, saca de la cuenta lo que ya tiene más de una hora.
  setInterval(renderLiquidations, 60_000);
}

// ---------- Mapa de calor de liquidaciones (estimado, src/heatmap.js) ----------
// La API da la rejilla tiempo × precio (0–255), las velas, los niveles clave y
// el resumen; aquí se pinta en un canvas con una escala de color tipo viridis.
const HM_STOPS = ['#2b0a3d', '#3b0f5c', '#46327e', '#365c8d', '#277f8e', '#1fa187', '#4ac16d', '#a0da39', '#fde725'];
const hm = { coin: 'BTC', range: '24h', data: null, raw: null, lut: null, timer: 0 };

function heatmapLut() {
  const rgb = HM_STOPS.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const lut = new Uint8ClampedArray(256 * 3);
  for (let v = 0; v < 256; v++) {
    const x = Math.pow(v / 255, 0.55) * (rgb.length - 1); // realza los niveles medios
    const i = Math.min(rgb.length - 2, Math.floor(x));
    const f = x - i;
    for (let k = 0; k < 3; k++) lut[v * 3 + k] = rgb[i][k] + (rgb[i + 1][k] - rgb[i][k]) * f;
  }
  return lut;
}

/* El mapa sobre Lightweight Charts (como el Volume Profile): las velas son la
   serie y la rejilla, las zonas y sus etiquetas las pinta HeatPrimitive. Así
   se puede ampliar y mover (rueda, pellizco, arrastrar, y la escala de precio
   arrastrando el eje). Columna t de la rejilla = vela t = índice lógico t. */
class HeatPrimitive {
  constructor() {
    this.d = null;
    this.img = null;
    this.views = [
      { zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this.drawBack(target) }) },
      { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.drawTop(target) }) },
    ];
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart;
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.chart = null;
  }

  paneViews() {
    return this.views;
  }

  // La rejilla en una imagen de cols × bins (fila de arriba = precio más alto).
  set(d, raw) {
    this.d = d;
    hm.lut ||= heatmapLut();
    const off = document.createElement('canvas');
    off.width = d.cols;
    off.height = d.bins;
    const g = off.getContext('2d');
    const img = g.createImageData(d.cols, d.bins);
    for (let t = 0; t < d.cols; t++) {
      for (let b = 0; b < d.bins; b++) {
        const v = raw[t * d.bins + b];
        const o = ((d.bins - 1 - b) * d.cols + t) * 4;
        img.data[o] = hm.lut[v * 3];
        img.data[o + 1] = hm.lut[v * 3 + 1];
        img.data[o + 2] = hm.lut[v * 3 + 2];
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    this.img = off;
    this.requestUpdate?.();
  }

  drawBack(target) {
    const d = this.d;
    if (!d || !this.img) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      // Todo el fondo con el color más bajo de la escala: al mover el mapa no quedan huecos.
      ctx.fillStyle = HM_STOPS[0];
      ctx.fillRect(0, 0, mediaSize.width, mediaSize.height);
      // logicalToCoordinate solo acepta índices enteros: el medio hueco a cada lado, con la distancia entre velas.
      const ts = this.chart.timeScale();
      const a = ts.logicalToCoordinate(0);
      const z = ts.logicalToCoordinate(d.cols - 1);
      const step = d.cols > 1 && a !== null && z !== null ? (z - a) / (d.cols - 1) : 0;
      const x0 = a === null ? null : a - step / 2;
      const x1 = z === null ? null : z + step / 2;
      const y0 = this.series.priceToCoordinate(d.hi);
      const y1 = this.series.priceToCoordinate(d.lo);
      if ([x0, x1, y0, y1].some((v) => v === null)) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.img, x0, y0, x1 - x0, y1 - y0);
      // A los lados de los datos, la primera y la última columna hasta el borde
      // (a la derecha, las zonas de liquidación de ahora).
      const W = mediaSize.width;
      if (x0 > 0) ctx.drawImage(this.img, 0, 0, 1, d.bins, 0, y0, x0, y1 - y0);
      if (x1 < W) ctx.drawImage(this.img, d.cols - 1, 0, 1, d.bins, x1, y0, W - x1, y1 - y0);
    });
  }

  drawTop(target) {
    const d = this.d;
    if (!d) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      const zones = d.zones || {};
      const band = Math.abs(this.series.priceToCoordinate(d.lo) - this.series.priceToCoordinate(d.lo + ((d.hi - d.lo) / d.bins) * 3));
      for (const [key, color] of [
        ['above', '#f87171'],
        ['below', '#34d399'],
      ]) {
        const zn = zones[key];
        if (!zn) continue;
        const zy = this.series.priceToCoordinate(zn.price);
        if (zy === null) continue;
        const isTarget = zones.target && zones.target.price === zn.price;
        ctx.fillStyle = `${color}${isTarget ? '40' : '26'}`;
        ctx.fillRect(0, zy - band / 2, W, band);
        ctx.strokeStyle = color;
        ctx.lineWidth = isTarget ? 2.5 : 1.5;
        ctx.setLineDash(isTarget ? [] : [6, 4]);
        ctx.beginPath();
        ctx.moveTo(0, zy);
        ctx.lineTo(W, zy);
        ctx.stroke();
        ctx.setLineDash([]);
        const label = `${isTarget ? '🎯 Imán · ' : ''}${key === 'above' ? 'Cortos' : 'Largos'} ${usdShort(zn.size)}`;
        ctx.font = `${isTarget ? 700 : 600} 12px Geist, system-ui, sans-serif`;
        const w = ctx.measureText(label).width + 14;
        const ly = key === 'above' ? zy - 24 : zy + 6;
        ctx.fillStyle = 'rgba(10,10,15,0.85)';
        ctx.fillRect(W - w - 8, ly, w, 18);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(W - w - 8, ly, w, 18);
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        ctx.fillText(label, W - w - 1, ly + 9);
      }
    });
  }
}

function hmChartCreate() {
  const box = document.querySelector('[data-hm-lwc]');
  const L = window.LightweightCharts;
  if (!box || !L) return false;
  const grid = 'rgba(255, 255, 255, 0.03)';
  hm.chart = L.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#0a0a0f' }, textColor: '#8b8b96', fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)', scaleMargins: { top: 0.02, bottom: 0.02 } },
    timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true, secondsVisible: false, rightOffset: 2, minBarSpacing: 0.5 },
    crosshair: { mode: L.CrosshairMode.Normal },
    localization: { locale: 'es-ES', priceFormatter: (p) => formatPrice(p) },
  });
  hm.series = hm.chart.addSeries(L.CandlestickSeries, {
    upColor: '#26c69a',
    downColor: '#ef5350',
    borderVisible: false,
    wickUpColor: '#26c69a',
    wickDownColor: '#ef5350',
    priceLineColor: 'rgba(255, 255, 255, 0.75)',
    // La escala abarca todo el mapa (no solo las velas).
    autoscaleInfoProvider: () => (hm.data ? { priceRange: { minValue: hm.data.lo, maxValue: hm.data.hi } } : null),
  });
  hm.prim = new HeatPrimitive();
  hm.series.attachPrimitive(hm.prim);
  return true;
}

function drawHeatmap({ fit = false } = {}) {
  const d = hm.data;
  if (!d || (!hm.chart && !hmChartCreate())) return;
  const dec = pricePrecision(d.price);
  hm.series.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
  hm.series.setData(d.candles.map(([t, o, h, l, c]) => ({ time: xzLocal(Math.round(t / 1000)), open: o, high: h, low: l, close: c })));
  hm.prim.set(d, hm.raw);
  if (fit) {
    hm.chart.priceScale('right').applyOptions({ autoScale: true });
    hm.chart.timeScale().fitContent();
  }
}

// Panel: el imán (la zona a la que es más probable que vaya el precio) y las dos zonas.
function renderHeatmapSide() {
  const d = hm.data;
  const z = d.zones || {};
  setText('[data-hm-title]', `${d.coin}USDT`);
  const pctText = (x) => `${x.pct > 0 ? '+' : ''}${formatNumber1(x.pct)} %`;
  const t = z.target;
  const box = document.querySelector('[data-hm-target]');
  box.classList.toggle('is-up', t?.side === 'above');
  box.classList.toggle('is-down', t?.side === 'below');
  setText('[data-hm-tlabel]', `🎯 Imán más probable · ${d.coin}`);
  setText('[data-hm-tprice]', t ? formatPrice(t.price) : '—');
  setText('[data-hm-tdir]', t ? `${t.side === 'above' ? '▲ Sube' : '▼ Baja'} ${pctText(t)} desde ${formatPrice(d.price)}` : '');
  setText('[data-hm-ttext]', t ? `Ahí se liquidarían unos ${usdShort(t.size)} de ${t.side === 'above' ? 'cortos' : 'largos'}. Es la zona más fuerte cerca del precio.` : 'Sin zonas claras ahora mismo.');
  setText('[data-hm-za]', z.above ? formatPrice(z.above.price) : '—');
  setText('[data-hm-za-text]', z.above ? `${pctText(z.above)} · ${usdShort(z.above.size)}` : '');
  setText('[data-hm-zb]', z.below ? formatPrice(z.below.price) : '—');
  setText('[data-hm-zb-text]', z.below ? `${pctText(z.below)} · ${usdShort(z.below.size)}` : '');
  setText('[data-hm-updated]', `· Actualizado ${new Date(d.updated).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`);
  // En pantalla completa, el imán en una línea junto al título.
  setText('[data-hm-fsinfo]', t ? `🎯 Imán ${formatPrice(t.price)} (${pctText(t)}) · ${usdShort(t.size)} de ${t.side === 'above' ? 'cortos' : 'largos'}` : '');
}
const formatNumber1 = (n) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(n);

async function loadHeatmap() {
  const msg = document.querySelector('[data-hm-msg]');
  const seq = (hm.seq = (hm.seq || 0) + 1);
  try {
    const res = await fetch(`${API.mapa}?moneda=${hm.coin}&rango=${hm.range}`, { headers: { Authorization: `Bearer ${session.get()}` } });
    const body = await res.json();
    if (seq !== hm.seq) return; // llegó tarde: ya se pidió otra moneda o rango
    if (!body.ok) throw new Error(body.code);
    const fit = !hm.data || hm.data.coin !== body.mapa.coin || hm.data.range !== body.mapa.range;
    hm.data = body.mapa;
    hm.raw = Uint8Array.from(atob(body.mapa.grid), (c) => c.charCodeAt(0));
    msg.hidden = true;
    drawHeatmap({ fit });
    renderHeatmapSide();
  } catch (err) {
    logWeb('heatmap', err);
    if (!hm.data) msg.textContent = err.message === 'no_deposit' ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} para desbloquear el mapa.` : 'No hemos podido cargar el mapa. Inténtalo en unos minutos.';
  }
}

function initHeatmap() {
  const chart = document.querySelector('[data-hm-chart]');
  if (!chart || !session.get()) return;
  const pick = (attr, key) =>
    document.querySelector(`[data-hm-${attr}s]`).addEventListener('click', (event) => {
      const button = event.target.closest(`[data-hm-${attr}]`);
      if (!button) return;
      hm[key] = button.dataset[`hm${attr[0].toUpperCase()}${attr.slice(1)}`];
      document.querySelectorAll(`[data-hm-${attr}]`).forEach((b) => b.classList.toggle('is-on', b === button));
      loadHeatmap();
    });
  initCoinMore(document.querySelector('[data-hm-coins]'), 'data-hm-coin');
  pick('coin', 'coin');
  pick('range', 'range');
  // Pantalla completa: la del navegador si se puede; si no (iPhone), el mapa
  // ocupa toda la pantalla por encima de todo, con el mismo botón para salir.
  const box = document.querySelector('.hm__main');
  const full = document.querySelector('[data-hm-full]');
  const isFull = () => document.fullscreenElement === box || box.classList.contains('is-full');
  const refresh = () => {
    const on = isFull();
    full.querySelector('span').textContent = on ? 'Salir' : 'Pantalla completa';
    full.setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('hm-lock', box.classList.contains('is-full'));
  };
  full.addEventListener('click', async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (box.classList.contains('is-full')) {
      box.classList.remove('is-full');
      return refresh();
    }
    if (document.fullscreenEnabled && box.requestFullscreen) {
      try {
        await box.requestFullscreen();
        return;
      } catch { /* sin log: el navegador no deja pantalla completa: se usa la de la web */ }
    }
    box.classList.add('is-full');
    refresh();
  });
  document.addEventListener('fullscreenchange', refresh);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && box.classList.contains('is-full')) full.click();
  });
  // Al pasar por encima: hora, precio y liquidaciones estimadas en ese punto.
  const tip = document.querySelector('[data-hm-tip]');
  if (hmChartCreate()) {
    hm.chart.subscribeCrosshairMove((param) => {
      const d = hm.data;
      if (!d || !param.point || param.logical == null) return (tip.hidden = true);
      const col = Math.round(param.logical);
      const price = hm.series.coordinateToPrice(param.point.y);
      if (col < 0 || col >= d.cols || price === null || price < d.lo || price > d.hi) return (tip.hidden = true);
      const bin = Math.min(d.bins - 1, Math.floor(((price - d.lo) / (d.hi - d.lo)) * d.bins));
      const value = hm.raw[col * d.bins + bin];
      tip.textContent = `${new Date(d.candles[col][0]).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${formatPrice(price)} · ≈ ${usdShort((value / 255) * d.max)}`;
      const w = chart.getBoundingClientRect().width;
      tip.style.left = `${Math.min(param.point.x + 12, w - 230)}px`;
      tip.style.top = `${Math.max(0, param.point.y - 34)}px`;
      tip.hidden = false;
    });
  }
  loadHeatmap();
  // Cada minuto, el mapa al día.
  setInterval(() => !document.hidden && loadHeatmap(), 60_000);
}

// Datos de LBANK al día sin botón: con la página abierta, el volumen se vuelve a
// pedir en segundo plano cada 5 minutos (la API guarda cada resultado 4 min)
// y, si la pestaña está oculta, al volver a ella. Si el historial aún se está
// cargando, al minuto. Si una consulta falla, no se repite antes de 5 min,
// porque cada una cuenta en los límites de /api/login.
const REFRESH_MS = 5 * 60_000;
const REFRESH_RETRY_MS = 5 * 60_000;
const REFRESH_KEY = 'xz_refreshed';
let refreshTimer = null;

function keepFresh(profile, render, tries = 0) {
  clearTimeout(refreshTimer);
  const loadingHistory = profile.volume?.complete === false;
  if (loadingHistory && tries >= 5) return;
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(REFRESH_KEY)) || 0;
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  const now = Date.now();
  // Cuenta pendiente de verificar como socio: se vuelve a mirar cada 3 minutos.
  const due = loadingHistory ? 60_000 : profile.pending ? 3 * 60_000 : Math.max((profile.checkedAt || 0) + REFRESH_MS, last + REFRESH_RETRY_MS) - now;
  const run = async () => {
    if (document.hidden) {
      document.addEventListener('visibilitychange', run, { once: true });
      return;
    }
    try {
      sessionStorage.setItem(REFRESH_KEY, String(Date.now()));
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    const data = await requestLogin(profile.uid, { refresh: true });
    if (!data.ok || !data.token || !data.profile) {
      keepFresh(profile, render, tries + 1);
      return;
    }
    saveSession(data.token, data.profile);
    render(data.profile);
    keepFresh(data.profile, render, tries + 1);
  };
  refreshTimer = setTimeout(run, Math.max(0, due));
}

function medalIcon(tierId, size = 'md') {
  const svg = icon('medal');
  svg.setAttribute('class', `medal medal--${size} medal--${tierId}`);
  return svg;
}

const ordinal = (n) => `${n}.º`;
const position = (v) => (v?.entry?.puesto ? ordinal(v.entry.puesto) : 'Sin puesto');

/* Cashback diario (profile.cashback, src/cashback.js): lo que devuelve cada
   operación de futuros en LBANK, pagado cada día a las 10:02 de China (3:02
   en España en invierno, 4:02 en verano: cbPayClock). */
const CB_TZ = 'Europe/Madrid';
const CB_RATE = 0.1;
const CB_FEE = 0.0006; // comisión de taker de futuros de LBANK
// Siempre a la baja (redondeo hacia abajo): mejor que cobre algo más que algo menos.
const floorCb = (n) => Math.floor((Number(n) || 0) * 100 + 1e-6) / 100;
const formatCb = (n) => `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(floorCb(n))} USDT`;
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
// Día de LBANK (inicio en UTC+8) → «22 dic».
const cbDay = (ts) => {
  const d = lbankDate(ts);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
};
const madridDate = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: CB_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ts);
const madridClock = (ts) => new Intl.DateTimeFormat('es-ES', { timeZone: CB_TZ, hour: 'numeric', minute: '2-digit' }).format(ts);
// Hora del pago: «hoy a las 3:02», «mañana a las 3:02», «el 21 dic a las 3:02».
function cbWhen(ts, now = Date.now()) {
  const day = madridDate(ts);
  const at = `a las ${madridClock(ts)}`;
  if (day === madridDate(now)) return `hoy ${at}`;
  if (day === madridDate(now + 86_400_000)) return `mañana ${at}`;
  if (day === madridDate(now - 86_400_000)) return `ayer ${at}`;
  const [, m, d] = day.split('-').map(Number);
  return `el ${d} ${MONTHS_SHORT[m - 1]} ${at}`;
}
// El día de LBANK en curso: cuándo cierra (00:00 en UTC+8, las 17:00 o 18:00 en
// España) y cuándo se paga (10 h 2 min después: las 10:02 de China, 02:02 UTC).
function cbOpenDay(now = Date.now()) {
  const closeAt = Math.floor((now + 8 * 3_600_000) / 86_400_000) * 86_400_000 + 86_400_000 - 8 * 3_600_000;
  return { closeAt, payAt: closeAt + 602 * 60_000 };
}

// Importe con «USDT» en pequeño (para que quepa en las tarjetas del móvil).
function setCb(selector, n, sign = '') {
  const num = `${sign}${formatCb(n).replace(/\s*USDT$/, '')}`;
  document.querySelectorAll(selector).forEach((node) => {
    node.textContent = num;
    node.append(' ', el('small', 'kpi__unit', 'USDT'));
  });
}

// Cashback: «Hoy, en directo». El volumen de futuros del día de LBANK en curso
// (la API suma las operaciones de hoy, que LBANK da en 1–2 min) y el cashback
// que genera. Con la página abierta se pide cada 5 min (keepFresh).
function renderCashbackToday(profile, state = cbCachedState()) {
  const now = Date.now();
  const start = Math.floor((now + 8 * 3_600_000) / 86_400_000) * 86_400_000 - 8 * 3_600_000;
  const today = (profile.cashback?.days || []).find((d) => d.date === start);
  const volume = today?.volume || 0;
  const cashback = today ? today.cashback : volume * CB_FEE * CB_RATE;
  // Cuenta solo con la solicitud aprobada y desde el día de inicio (cb_desde).
  const active = cbActive(state, start);
  setCb('[data-cb-today-vol]', volume);
  setCb('[data-cb-today-cb]', cashback, floorCb(cashback) > 0 ? '≈ +' : '');
  setText('[data-cb-today-label]', active ? 'Cashback generado hoy' : 'Cashback que generarías hoy');
  const at = profile.checkedAt ? `Datos de LBANK de las ${madridClock(profile.checkedAt)} · ` : '';
  const starts = state?.estado === 'aprobado' && state.desde > start ? `Tu cashback empieza ${cbWhen(state.desde, now)}. ` : '';
  const tail = starts
    ? starts
    : !volume
      ? 'Aún no has operado hoy.'
      : active
        ? `Lo cobras ${cbWhen(cbOpenDay(now).payAt, now)}.`
        : state?.estado === 'pendiente'
          ? 'Lo cobrarás cuando aprobemos tu solicitud.'
          : 'Solicítalo para cobrarlo.';
  setText('[data-cb-today-note]', `${at}cada 10 min. ${tail} Aproximado: el importe exacto lo calcula LBANK.`);
}

// Inicio: la tarjeta del cashback (lo cobrado hoy, lo que se cobra mañana y el mes).
// Página /cashback/: último pago, próximo, mes, total, día a día y calculadora.
// Solo los días desde que empieza su cashback (aprobado: cb_desde). La sesión
// trae los últimos 62 días; si empezó antes, el total es el de esos días (a la baja).
function cbSince(cb, desde) {
  if (!desde) return cb;
  const days = (cb.days || []).filter((d) => d.date >= desde);
  const sum = (list) => list.reduce((s, d) => s + d.cashback, 0);
  const pending = days.filter((d) => !d.paid);
  const monthStart = Date.UTC(lbankDate(Date.now()).getUTCFullYear(), lbankDate(Date.now()).getUTCMonth(), 1) - 8 * 3_600_000;
  const oldest = (cb.days || []).length ? cb.days[cb.days.length - 1].date : desde;
  return {
    ...cb,
    days,
    start: Math.max(desde, cb.start || 0),
    last: days.find((d) => d.paid) || null,
    pending: pending.length ? { cashback: sum(pending), paidAt: pending[pending.length - 1].paidAt } : null,
    month: sum(days.filter((d) => d.date >= monthStart)),
    total: sum(days),
    partial: desde < oldest && (cb.days || []).length >= 60,
  };
}

function renderCashbackPage(profile, state = cbCachedState()) {
  renderUid();
  renderCashbackToday(profile, state);
  const cb = cbSince(profile.cashback || {}, state?.desde);
  const now = Date.now();
  setCb('[data-cb-last]', cb.last?.cashback || 0, cb.last ? '≈ ' : '');
  setText('[data-cb-last-note]', cb.last ? `Cobrado ${cbWhen(cb.last.paidAt, now)} · por lo operado el ${cbDay(cb.last.date)}` : 'Aún sin pagos');
  if (cb.pending) setCb('[data-cb-next]', cb.pending.cashback, '≈ ');
  else setText('[data-cb-next]', 'En curso');
  setText(
    '[data-cb-next-note]',
    cb.pending
      ? `Se ingresa ${cbWhen(cb.pending.paidAt, now)}`
      : `Lo que operes hasta ${cbWhen(cbOpenDay(now).closeAt, now)} lo cobras ${cbWhen(cbOpenDay(now).payAt, now)}`
  );
  setCb('[data-cb-month]', cb.month, cb.month > 0 ? '≈ ' : '');
  setCb('[data-cb-total]', cb.total, cb.total > 0 ? '≈ ' : '');
  setText('[data-cb-total-note]', cb.partial ? 'Últimos 2 meses' : cb.start ? `Desde el ${cbDay(cb.start)}` : '');

  const table = document.querySelector('[data-cb-table]');
  const days = (cb.days || []).slice(0, 31);
  document.querySelector('[data-cb-empty]').hidden = days.length > 0;
  if (state?.desde > now) setText('[data-cb-empty]', `Tu cashback empieza ${cbWhen(state.desde, now)}: lo que operes desde entonces lo cobras al día siguiente a las ${cbPayClock()}.`);
  table.hidden = !days.length;
  const head = el('tr');
  for (const h of ['Día operado', 'Cashback', 'Pago', 'Volumen operado']) head.append(el('th', '', h));
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  for (const d of days) {
    const tr = el('tr', d.paid ? '' : 'is-live');
    const cell = (main, small, cls = '') => {
      const td = el('td', cls);
      td.append(el('strong', '', main));
      if (small) td.append(el('small', '', small));
      return td;
    };
    tr.append(
      cell(cbDay(d.date)),
      cell(`≈ +${formatCb(d.cashback)}`, '', 'is-up'),
      cell(d.paid ? 'Pagado' : 'Pendiente', cbWhen(d.paidAt, now), d.paid ? '' : 'cb-pending'),
      cell(formatVol(d.volume))
    );
    tbody.append(tr);
  }
  table.replaceChildren(thead, tbody);
  setText('[data-cb-note]', '≈ Aproximado: el 10 % de la comisión que pagas de verdad. El importe exacto lo paga LBANK.');
  renderCashbackCalc();
}

const CB_CALC_KEY = 'xz_cb_calc';
const cbCalc = { margin: 100, lev: 52, trades: 5 };
try {
  Object.assign(cbCalc, JSON.parse(localStorage.getItem(CB_CALC_KEY)) || {});
} catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }

// Calculadora (Cashback y portada): margen × apalancamiento × 2 × operaciones × 0,06 % × 10 %.
function renderCashbackCalc() {
  const day = cbCalc.margin * cbCalc.lev * 2 * cbCalc.trades * CB_FEE * CB_RATE;
  setText('[data-cb-day]', `≈ +${formatCb(day)}`);
  setText('[data-cb-30]', `≈ +${formatCb(day * 30)}`);
  setText('[data-cb-trades-out]', String(cbCalc.trades));
  const range = document.querySelector('[data-cb-trades]');
  if (range) range.value = String(cbCalc.trades);
  document.querySelectorAll('[data-cb-margin]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.cbMargin) === cbCalc.margin));
  document.querySelectorAll('[data-cb-lev]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.cbLev) === cbCalc.lev));
}

function initCashbackCalc() {
  if (!document.querySelector('[data-cb-day]')) return;
  const save = () => {
    try {
      localStorage.setItem(CB_CALC_KEY, JSON.stringify(cbCalc));
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    renderCashbackCalc();
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cb-margin], [data-cb-lev]');
    if (!b) return;
    if (b.dataset.cbMargin) cbCalc.margin = Number(b.dataset.cbMargin);
    if (b.dataset.cbLev) cbCalc.lev = Number(b.dataset.cbLev);
    save();
  });
  document.querySelector('[data-cb-trades]')?.addEventListener('input', (e) => {
    cbCalc.trades = Math.max(1, Math.min(30, Number(e.target.value) || 1));
    save();
  });
  renderCashbackCalc();
}

/* Solicitud de cashback (src/solicitudes.js): el socio lo solicita, queda
   «pendiente» y el dueño lo aprueba a mano. Aprobado, ve sus cifras desde el
   día de inicio (desde). El último estado se guarda para el menú. */
const CB_STATE_KEY = 'xz_cb_estado';
function cbCachedState() {
  try {
    const v = JSON.parse(localStorage.getItem(CB_STATE_KEY));
    return v && typeof v === 'object' ? v : null;
  } catch { // sin log: almacenamiento del navegador (privado o lleno)
    return null;
  }
}
function cbSaveState(state) {
  try {
    if (state) localStorage.setItem(CB_STATE_KEY, JSON.stringify(state));
    else localStorage.removeItem(CB_STATE_KEY);
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
}
const cbActive = (state, day) => state?.estado === 'aprobado' && (!state.desde || day >= state.desde);

async function cashbackApi(method = 'GET') {
  const res = await fetch(API.cashback, { method, headers: { Authorization: `Bearer ${session.get()}` } });
  return res.json().catch(() => ({ ok: false, code: 'unavailable' }));
}

const CB_REQ_ERRORS = {
  demo: 'Cuenta de demostración: no puede solicitar el cashback.',
  not_member: 'Primero tu UID tiene que salir como socio de XZ TRADERS en LBANK.',
  lbank_only: 'El cashback es solo para cuentas de LBANK.',
  no_session: 'Tu sesión ha caducado: vuelve a entrar.',
};

// El recuadro de la solicitud: sin pedir, pendiente o rechazada. Aprobado, se oculta.
function renderCashbackRequest(state, { error } = {}) {
  const box = document.querySelector('[data-cb-req]');
  if (!box) return;
  const estado = state?.estado || null;
  box.hidden = estado === 'aprobado';
  box.classList.toggle('is-wait', estado === 'pendiente');
  box.classList.toggle('is-no', estado === 'rechazado');
  const now = Date.now();
  const copy = {
    null: ['GRATIS', 'Activa tu cashback', 'Pídelo una vez y lo activamos en tu cuenta de LBANK.'],
    pendiente: ['PENDIENTE', 'Solicitud enviada', `La revisamos y te avisamos. Luego verás aquí lo que cobras cada día.${state?.solicitado ? ` Solicitado ${cbWhen(state.solicitado, now)}.` : ''}`],
    rechazado: ['NO APROBADA', 'Solicitud no aprobada', 'Escríbenos por Soporte o vuelve a solicitarlo.'],
  }[estado] || [];
  setText('[data-cb-req-badge]', copy[0] || '');
  setText('[data-cb-req-title]', copy[1] || '');
  setText('[data-cb-req-text]', copy[2] || '');
  const btn = box.querySelector('[data-cb-req-btn]');
  btn.hidden = estado === 'pendiente';
  btn.disabled = false;
  btn.querySelector('span:last-child').textContent = estado === 'rechazado' ? 'Volver a solicitar' : 'Solicitar cashback';
  const msg = box.querySelector('[data-cb-req-msg]');
  msg.hidden = !error;
  msg.textContent = error ? CB_REQ_ERRORS[error] || 'No se ha podido enviar. Prueba en un momento.' : '';
}

// Inicio: el cashback, lo primero. Aprobado: hoy, este mes y total. Si no: activarlo.
// Con el estado guardado se pinta al momento; sin él, al responder la API.
function renderHomeCashback(profile, state = cbCachedState()) {
  const box = document.querySelector('[data-hcb]');
  if (!box) return;
  const lbank = (profile?.exchange || 'lbank') !== 'bingx' && !IS_BINGX;
  const known = state !== null || box.dataset.known === '1';
  box.hidden = !profile || profile.pending || !lbank || !known;
  if (box.hidden) return;
  const estado = state?.estado || null;
  const on = estado === 'aprobado';
  box.classList.toggle('is-off', !on);
  box.querySelector('[data-hcb-nums]').hidden = !on;
  const now = Date.now();
  if (on) {
    const cb = cbSince(profile.cashback || {}, state.desde);
    const start = Math.floor((now + 8 * 3_600_000) / 86_400_000) * 86_400_000 - 8 * 3_600_000;
    const today = (profile.cashback?.days || []).find((d) => d.date === start);
    const todayCb = cbActive(state, start) ? (today ? today.cashback : 0) : 0;
    setText('[data-hcb-title]', 'Tu cashback');
    setText('[data-hcb-go]', 'Ver');
    setCb('[data-hcb-today]', todayCb, floorCb(todayCb) > 0 ? '≈ +' : '');
    setCb('[data-hcb-month]', cb.month || 0, cb.month > 0 ? '≈ ' : '');
    setCb('[data-hcb-total]', cb.total || 0, cb.total > 0 ? '≈ ' : '');
    setText('[data-hcb-note]', cb.pending ? `Próximo pago: ≈ ${formatCb(cb.pending.cashback)}, ${cbWhen(cb.pending.paidAt, now)}.` : `Lo que operes hoy lo cobras ${cbWhen(cbOpenDay(now).payAt, now)}.`);
  } else if (estado === 'pendiente') {
    setText('[data-hcb-title]', 'Solicitud enviada');
    setText('[data-hcb-go]', 'Ver');
    setText('[data-hcb-note]', 'La revisamos y te avisamos. Luego verás aquí lo que cobras.');
  } else {
    setText('[data-hcb-title]', 'Activa tu cashback');
    setText('[data-hcb-go]', 'Activar');
    setText('[data-hcb-note]', 'Gratis. Te devolvemos el 10 % de la comisión de tus futuros, cada día.');
  }
}

function loadHomeCashback() {
  if (!document.querySelector('[data-hcb]') || IS_BINGX) return;
  cashbackApi()
    .then((data) => {
      const box = document.querySelector('[data-hcb]');
      if (data.ok) {
        box.dataset.known = '1';
        cbSaveState(data.cashback || null);
      } else if (data.code === 'lbank_only') return;
      if (data.ok) renderHomeCashback(home.profile, data.cashback || null);
    })
    .catch((err) => logWeb('cashback inicio', err));
}

// Exchanges: en la tarjeta de su exchange, «Tu exchange» y el botón de operar.
function initExchangesPage() {
  const card = document.querySelector(`[data-ex-card="${IS_BINGX ? 'bingx' : 'lbank'}"]`);
  if (!card) return;
  card.classList.add('is-mine');
  setText(`[data-ex-card="${IS_BINGX ? 'bingx' : 'lbank'}"] [data-ex-tag]`, 'Tu exchange');
  setText(`[data-ex-card="${IS_BINGX ? 'bingx' : 'lbank'}"] [data-ex-label]`, `Operar en ${IS_BINGX ? 'BingX' : 'LBANK'}`);
  card.querySelector('[data-ex-btn]').href = LINKS[IS_BINGX ? 'bingx-trade' : 'trade'];
}

function initCashbackPage() {
  const goHome = () => window.location.replace(accessUrl);
  if (!session.get()) return goHome();
  initCashbackCalc();
  let state = cbCachedState();
  let profile = null;
  // Cifras (último pago, mes, día a día) solo con la solicitud aprobada.
  const show = () => {
    document.querySelectorAll('[data-cb-live]').forEach((n) => (n.hidden = state?.estado !== 'aprobado'));
    renderCashbackRequest(state);
    if (!profile) return;
    if (state?.estado === 'aprobado') renderCashbackPage(profile, state);
    else {
      renderUid();
      renderCashbackToday(profile, state);
    }
  };
  const setState = (next) => {
    state = next;
    cbSaveState(next);
    show();
  };
  show();
  document.querySelector('[data-cb-req-btn]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.classList.add('is-busy');
    const data = await cashbackApi('POST').catch((err) => (logWeb('cashback solicitar', err), { ok: false, code: 'unavailable' }));
    btn.classList.remove('is-busy');
    if (data.ok && data.cashback) setState(data.cashback);
    else renderCashbackRequest(state, { error: data.code || 'unavailable' });
  });
  cashbackApi()
    .then((data) => {
      if (data.ok && data.cashback) setState(data.cashback);
      else if (data.code === 'lbank_only') setState(null);
    })
    .catch((err) => logWeb('cashback estado', err));
  fetchProfile()
    .then((p) => {
      if (!p) return goHome();
      profile = p;
      show();
      keepFresh(p, (next) => {
        profile = next;
        show();
      });
      document.querySelector('[data-dash-loading]').hidden = true;
      document.querySelector('[data-dash-content]').hidden = false;
      document.getElementById('top').setAttribute('aria-busy', 'false');
    })
    .catch((err) => {
      logWeb('panel', err);
      document.querySelector('[data-dash-loading]').replaceChildren(loginErrorBox('unavailable'));
    });
}

// Página /indicadores/: los indicadores de TradingView. Son de todos los socios
// con el depósito mínimo y su primera operación de futuros: si le falta algo,
// lo que le falta.
function indicatorCard(b) {
  const card = el('article', `perk ind${b.unlocked ? ' is-unlocked' : ''}`);
  const head = el('div', 'perk__head');
  const badge = el('span', 'perk__icon');
  badge.append(icon(b.unlocked ? PERK_ICONS[b.id] || 'i-indicator' : 'i-lock'));
  head.append(badge, el('span', 'perk__tier ind__tier', b.unlocked ? 'Desbloqueado' : 'Bloqueado'));
  card.append(head, el('h3', '', b.title), el('p', '', b.text));
  if (b.unlocked && isSafeUrl(b.url)) card.append(linkButton(b.cta, b.url, true));
  else if (b.unlocked && b.demo) card.append(el('p', 'perk__lock', 'Cuenta de demostración: sin enlace'));
  else if (b.unlocked && b.hidden) card.append(el('p', 'perk__lock', 'Acceso activo'));
  else if (b.needsDeposit || b.needsTrade) {
    const lock = el('p', 'perk__lock ind__lock');
    lock.append(
      el('strong', '', b.needsDeposit ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} para desbloquearlo` : 'Haz tu primera operación de futuros'),
      el('span', '', b.needsDeposit ? `En tu cuenta de ${EXCHANGE_NAME}` : 'Y se desbloquea al momento')
    );
    card.append(lock);
  }
  return card;
}

function renderIndicatorsPage(profile) {
  renderUid();
  const list = profile.benefits.filter((b) => b.category === 'indicador');
  const mine = list.filter((b) => b.unlocked);
  setText('[data-in-count]', `${mine.length} de ${list.length}`);
  setDepositNotice(profile);
  setText(
    '[data-in-next]',
    profile.pending
      ? `Verifica tu cuenta de ${EXCHANGE_NAME} como socio de XZ TRADERS (en Inicio, Tus tareas) para desbloquear todos los indicadores.`
      : profile.deposit?.ok === false
      ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} y haz tu primera operación de futuros para desbloquear todos los indicadores.`
      : list.some((b) => b.needsTrade)
      ? `Haz tu primera operación de futuros en ${EXCHANGE_NAME} y se desbloquean los ${list.length} indicadores.`
      : mine.length === list.length
      ? '¡Tienes todos los indicadores de XZ TRADERS!'
      : 'Estamos activando el resto de tus indicadores: aparecerán aquí muy pronto.'
  );
  document.querySelector('[data-in-list]').replaceChildren(...list.map(indicatorCard));
}

function initIndicatorsPage() {
  const goHome = () => window.location.replace(accessUrl);
  if (!session.get()) return goHome();
  fetchProfile()
    .then((profile) => {
      if (!profile) return goHome();
      renderIndicatorsPage(profile);
      keepFresh(profile, renderIndicatorsPage);
      document.querySelector('[data-dash-loading]').hidden = true;
      document.querySelector('[data-dash-content]').hidden = false;
      document.getElementById('top').setAttribute('aria-busy', 'false');
    })
    .catch((err) => {
      logWeb('panel', err);
      document.querySelector('[data-dash-loading]').replaceChildren(loginErrorBox('unavailable'));
    });
}

const formatPct = (n) => `${n.toLocaleString('es-ES', { maximumFractionDigits: n < 1 ? 1 : 0 })} %`;

const compactUsdt = (n) => `${formatCompact(Math.max(0, n))} USDT`;

function initDashboard() {
  const token = session.get();
  const goHome = () => window.location.replace(accessUrl);
  if (!token) return goHome();

  const loading = document.querySelector('[data-dash-loading]');
  loadHomeCashback();
  const cached = cachedProfile();
  if (cached) {
    renderDashboard(cached);
    keepFresh(cached, renderDashboard);
    return;
  }

  fetch(API.me, { headers: { Authorization: `Bearer ${token}` } })
    .then((r) => r.json())
    .then((data) => {
      if (data?.ok && data.profile) {
        dataCache.set('me', { token, profile: data.profile });
        renderDashboard(data.profile);
        keepFresh(data.profile, renderDashboard);
      } else {
        dropSession();
        goHome();
      }
    })
    .catch((err) => {
      logWeb('panel', err);
      loading.replaceChildren(loginErrorBox('unavailable'));
    });


}

function initYear() {
  const year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();
}

// Mes de la tarjeta de socio: el mes y año en que se visita la web (ej. 10 · 2026).
function initVipDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  document.querySelectorAll('[data-alta]').forEach((el) => {
    el.textContent = `${month} · ${now.getFullYear()}`;
  });
}

/* Ranking semanal (/socios/ranking/; GET /api/ranking, src/ranking.js): el
   volumen de futuros en LBANK de los socios desde el lunes a las 00:00 de
   China. Arriba, «Premios en USDT próximamente», la cuenta atrás (con
   segundos) y «tu puesto» con una barra de lo que te falta para subir; luego
   el podio de los 3 primeros y la lista.
   Animaciones solo la primera vez que se pinta (no en cada actualización) y
   nunca con «reducir movimiento»: el podio sube (3.º, 2.º, 1.º), las cifras
   cuentan desde 0, las filas entran una a una y las barras crecen.
   El servidor ya manda el alias o el UID con asteriscos: aquí solo se pinta,
   siempre como texto. Cifras con «≈» y redondeadas a la baja. */
const RK_REFRESH_MS = 5 * 60_000;
const RK_COUNT_MS = 1100;
const rkFloor = (n) => Math.max(0, Math.floor(Number(n) || 0));
// Volumen del ranking: la cifra sola («≈ 12.345» o «≈ 12,3 M»); la unidad,
// «Vol. Trading», va aparte (rkUnit) o en la frase (rkVolTxt). Lo pidió el
// dueño: en el ranking, «Vol. Trading» en lugar de «USDT».
const RK_UNIT = 'Vol. Trading';
function rkVol(n) {
  const v = rkFloor(n);
  if (v >= 1e6) return `≈ ${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(Math.floor(v / 1e5) / 10)} M`;
  return `≈ ${formatNumber(v)}`;
}
const rkUnit = (cls) => el('span', `rk-unit ${cls}`, RK_UNIT);
/* Rango de trader (src/tiers.js, rankForVolume): «Plata III» con su gema del
   color del nivel. Lo calcula el servidor por el Vol. Trading de siempre. */
const RK_TIERS = ['socio', 'bronce', 'plata', 'oro', 'esmeralda', 'platino', 'diamante', 'elite', 'maestro', 'leyenda'];
const rkRankOk = (r) => r && RK_TIERS.includes(r.nivel) && typeof r.nombre === 'string' && r.nombre.length <= 20;
// «Tu rango: Plata III · ≈ N de Vol. Trading para Plata II» (panel de
// inicio y Mi perfil; el rango llega del servidor). Sin rango, no sale.
function paintRankLine(box, r, short = false) {
  if (!box) return;
  box.hidden = !rkRankOk(r);
  if (box.hidden) return;
  const next = r.siguiente && typeof r.siguiente.nombre === 'string' && Number.isFinite(Number(r.siguiente.faltan)) ? r.siguiente : null;
  const link = el('a', 'rank-line__link', 'Ver ranking');
  link.href = '/socios/ranking/';
  // short: en el panel el rango ya va en el título; solo lo que falta.
  box.replaceChildren(
    ...(short ? [] : [el('span', 'rank-line__label', 'Rango de trader'), rkRank(r, 'rk-rank--me')]),
    el('span', 'rank-line__next', next ? `≈ ${formatNumber(Math.max(1, Math.ceil(Number(next.faltan))))} de ${RK_UNIT} para ${next.nombre}` : 'El rango más alto.'),
    link
  );
}

function rkRank(r, cls = '') {
  const b = el('span', `rk-rank${cls ? ` ${cls}` : ''}`);
  if (!rkRankOk(r)) {
    b.classList.add('is-none');
    b.textContent = 'Sin rango';
    return b;
  }
  b.dataset.tier = r.nivel;
  b.append(el('i', 'rk-rank__gem'), document.createTextNode(r.nombre));
  return b;
}
const rkOrdinal = (n) => `${n}.º`;
// Inicial para el círculo: la primera letra o cifra del nombre.
const rkInitial = (name) => (String(name).match(/[\p{L}\p{N}]/u)?.[0] || '#').toUpperCase();
function rkAvatar(name, cls = 'rk-av', foto = null) {
  const av = el('span', cls, rkInitial(name));
  if (typeof foto === 'string' && /^[\w-]{22}$/.test(foto)) av.dataset.foto = foto;
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
  av.dataset.hue = String(Math.floor(h / 30)); // 12 tonos (CSS)
  av.setAttribute('aria-hidden', 'true');
  return av;
}
const rkSafe = (f) => f && Number.isFinite(Number(f.puesto)) && typeof f.nombre === 'string' && Number.isFinite(Number(f.volumen));

// Cifra que cuenta desde 0 hasta `value` (con «≈ … USDT»). Mientras cuenta,
// lleva la clase rk-count; al acabar, el texto final exacto.
function rkCount(node, value, delay = 0, fmt = rkVol) {
  node.textContent = fmt(value);
  if (!rkCount.on) return node;
  node.classList.add('rk-count');
  node.textContent = fmt(0);
  const go = (t0) => {
    const step = (t) => {
      const k = Math.min(1, (t - t0) / RK_COUNT_MS);
      node.textContent = fmt(value * (1 - (1 - k) ** 3));
      if (k < 1) requestAnimationFrame(step);
      else {
        node.textContent = fmt(value);
        node.classList.remove('rk-count');
      }
    };
    requestAnimationFrame(step);
  };
  setTimeout(() => requestAnimationFrame(go), delay);
  return node;
}

function rkClock(fin) {
  const box = document.querySelector('[data-rk-clock]');
  if (!box || !Number.isFinite(fin)) return;
  const two = (n) => String(n).padStart(2, '0');
  const paint = () => {
    const left = Math.max(0, fin - Date.now());
    box.querySelector('[data-rk-d]').textContent = String(Math.floor(left / 86_400_000));
    box.querySelector('[data-rk-h]').textContent = two(Math.floor((left % 86_400_000) / 3_600_000));
    box.querySelector('[data-rk-m]').textContent = two(Math.floor((left % 3_600_000) / 60_000));
    box.querySelector('[data-rk-s]').textContent = two(Math.floor((left % 60_000) / 1000));
    box.classList.toggle('is-ending', left < 86_400_000); // el último día, en rojo
    box.hidden = false;
  };
  paint();
  clearInterval(rkClock.timer);
  rkClock.timer = setInterval(paint, 1000);
}

function rkMe(body, top) {
  const me = document.querySelector('[data-rk-me]');
  const trade = me.querySelector('[data-rk-trade]');
  trade.href = LINKS.trade;
  const yo = rkSafe(body.yo) ? body.yo : null;
  me.classList.toggle('is-in', Boolean(yo));
  me.classList.toggle('is-top', Boolean(yo && yo.puesto <= 3));
  me.querySelector('[data-rk-me-pos]').textContent = yo ? `#${yo.puesto}` : '—';
  const title = me.querySelector('[data-rk-me-title]');
  const sub = me.querySelector('[data-rk-me-sub]');
  const goal = me.querySelector('[data-rk-goal]');
  const bar = me.querySelector('[data-rk-bar]');
  const label = trade.querySelector('[data-rk-trade-txt]');
  label.textContent = 'Operar en LBANK';
  trade.hidden = false;
  const third = top.find((f) => Number(f.puesto) === 3);
  let pct = null;
  goal.textContent = '';
  if (IS_BINGX) {
    title.textContent = 'El ranking es de los socios de LBANK.';
    sub.textContent = 'Opera en futuros en LBANK con el enlace de XZ TRADERS y entra.';
    trade.hidden = true;
  } else if (!yo) {
    title.textContent = 'Aún no estás en el ranking.';
    sub.textContent = 'Con tu primera operación de futuros de esta semana, entras. ¿Hasta dónde subes?';
    label.textContent = 'Entrar en el ranking';
  } else if (yo.puesto === 1) {
    title.textContent = `Vas el 1.º · ${rkVol(yo.volumen)} ${RK_UNIT}`;
    sub.textContent = 'Nadie ha movido más esta semana. Defiende el puesto.';
    label.textContent = 'Defender el 1.º';
    pct = 100;
  } else {
    const faltan = Math.max(1, Math.ceil(Number(yo.faltan) || 0));
    title.textContent = `Vas el ${rkOrdinal(yo.puesto)} · ${rkVol(yo.volumen)} ${RK_UNIT}`;
    sub.textContent = `Te faltan ≈ ${formatNumber(faltan)} de ${RK_UNIT} para el ${rkOrdinal(yo.puesto - 1)} puesto.`;
    if (yo.puesto > 3 && third) goal.textContent = `Para el podio: ≈ ${formatNumber(Math.max(1, Math.ceil(Number(third.volumen) - Number(yo.volumen))))} de ${RK_UNIT}.`;
    label.textContent = `Subir al ${rkOrdinal(yo.puesto - 1)}`;
    const v = Number(yo.volumen) || 0;
    pct = Math.max(3, Math.min(99, (v / (v + faltan)) * 100));
  }
  goal.hidden = !goal.textContent;
  // Tu rango y lo que te falta para el siguiente (no en BingX).
  const rank = me.querySelector('[data-rk-rank]');
  const mine = !IS_BINGX && rkRankOk(body.miRango) ? body.miRango : null;
  rank.hidden = !mine;
  if (mine) {
    const next = mine.siguiente && typeof mine.siguiente.nombre === 'string' && Number.isFinite(Number(mine.siguiente.faltan)) ? mine.siguiente : null;
    rank.replaceChildren(
      el('span', 'rk-me__rank-label', 'Tu rango'),
      rkRank(mine, 'rk-rank--me'),
      el('span', 'rk-me__rank-next', next ? `≈ ${formatNumber(Math.max(1, Math.ceil(Number(next.faltan))))} de ${RK_UNIT} para ${next.nombre}` : 'El rango más alto. Leyenda.')
    );
  }
  bar.parentElement.hidden = pct === null;
  if (pct !== null) {
    bar.style.setProperty('--p', `${pct.toFixed(1)}%`);
    // Crece desde 0 (CSS: transición de width).
    requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add('is-on')));
  }
  me.hidden = false;
}

/* Fotos de perfil en el ranking: el servidor da una clave por foto
   (/api/ranking → foto) y la foto se pide aparte (/api/ranking/foto), de 3
   en 3. Se guardan mientras la página está abierta. Si no llega, la inicial. */
const rkFotos = new Map(); // clave → data URL | null
const RK_PHOTO_OK = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
function rkPutPhoto(av, url) {
  if (!url || av.querySelector('img')) return;
  const img = el('img', 'rk-av__img');
  img.alt = '';
  img.decoding = 'async';
  img.src = url;
  av.classList.add('has-photo');
  av.append(img);
}
async function rkPhotos() {
  const avs = [...document.querySelectorAll('[data-rk] [data-foto]')];
  const pending = [];
  for (const av of avs) {
    const key = av.dataset.foto;
    if (rkFotos.has(key)) rkPutPhoto(av, rkFotos.get(key));
    else if (!pending.includes(key)) pending.push(key);
  }
  const one = async (key) => {
    let url = null;
    try {
      const res = await fetch(`${API.rankingFoto}?f=${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${session.get()}` } });
      const body = await res.json();
      if (body.ok && typeof body.foto === 'string' && RK_PHOTO_OK.test(body.foto)) url = body.foto;
    } catch { /* sin log: foto del ranking opcional: sale la inicial */ }
    rkFotos.set(key, url);
    document.querySelectorAll(`[data-rk] [data-foto="${key}"]`).forEach((av) => rkPutPhoto(av, url));
  };
  for (let i = 0; i < pending.length; i += 3) await Promise.all(pending.slice(i, i + 3).map(one));
}

// «Ver todos los rangos»: los 10 niveles (la escala la manda el servidor).
function rkScale(escala) {
  const box = document.querySelector('[data-rk-ranks]');
  const list = Array.isArray(escala) ? escala.filter((r) => rkRankOk(r) && Number.isFinite(Number(r.desde))) : [];
  if (!box || !list.length) return;
  const ol = box.querySelector('[data-rk-scale]');
  ol.replaceChildren(
    ...list.map((r) => {
      const li = el('li', 'rk-ranks__item');
      li.append(rkRank(r), el('span', 'rk-ranks__div', Number(r.divisiones) > 1 ? 'V → I' : 'Sin divisiones'), el('span', 'rk-ranks__min', Number(r.desde) > 0 ? `desde ≈ ${formatNumber(Number(r.desde))}` : 'desde tu 1.ª operación'));
      return li;
    })
  );
  box.hidden = false;
}

function rkPaint(body, first = false) {
  const top = (Array.isArray(body.top) ? body.top : []).filter(rkSafe).slice(0, 50);
  rkCount.on = first && !REDUCE_MOTION;
  const start = document.querySelector('[data-rk-start]');
  if (start && Number.isFinite(body.semana)) start.textContent = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: 'numeric', minute: '2-digit' }).format(body.semana);
  rkClock(Number(body.fin));
  rkMe(body, top);
  const root = document.querySelector('[data-rk]');
  if (rkCount.on) root.classList.add('rk-anim');

  // Podio (2.º, 1.º, 3.º) y la lista.
  const podium = document.querySelector('[data-rk-podium]');
  const list = document.querySelector('[data-rk-list]');
  const empty = document.querySelector('[data-rk-empty]');
  podium.replaceChildren();
  list.replaceChildren();
  empty.hidden = top.length > 0;
  podium.hidden = !top.length;
  list.hidden = top.length <= 3;
  const lead = Math.max(1, Number(top[0]?.volumen) || 1);
  // Suben en orden: 3.º, 2.º y el 1.º el último (más tarde, con más brillo).
  const RISE = { 3: 0, 2: 180, 1: 380 };
  for (const f of [top[1], top[0], top[2]]) {
    if (!f) continue;
    const li = el('li', `rk-step rk-step--${f.puesto}${f.yo ? ' is-me' : ''}`);
    li.style.setProperty('--d', `${RISE[f.puesto] ?? 0}ms`);
    const medal = el('span', 'rk-step__medal', String(f.puesto));
    medal.setAttribute('aria-label', `${rkOrdinal(f.puesto)} puesto`);
    const who = el('span', 'rk-step__who');
    who.append(rkAvatar(f.nombre, 'rk-av rk-av--lg', f.foto), medal);
    if (f.puesto === 1) who.append(el('span', 'rk-step__crown', '♛'));
    const name = el('span', 'rk-step__name', f.nombre);
    if (f.yo) name.append(el('span', 'rk-you', 'Tú'));
    li.append(who, name, rkRank(f.rango, 'rk-step__rank'), rkCount(el('span', 'rk-step__vol'), f.volumen, 300 + (RISE[f.puesto] ?? 0)), rkUnit('rk-step__unit'), el('span', 'rk-step__base', rkOrdinal(f.puesto)));
    podium.append(li);
  }
  top.slice(3).forEach((f, i) => {
    const li = el('li', `rk-row${f.yo ? ' is-me' : ''}`);
    const d = 600 + Math.min(i, 15) * 60;
    li.style.setProperty('--d', `${d}ms`);
    const bar = el('span', 'rk-row__bar');
    bar.style.setProperty('--w', `${Math.max(2, Math.min(100, (Number(f.volumen) / lead) * 100)).toFixed(1)}%`);
    const name = el('span', 'rk-row__name', f.nombre);
    if (f.yo) name.append(el('span', 'rk-you', 'Tú'));
    const whoBox = el('span', 'rk-row__who');
    whoBox.append(name, rkRank(f.rango, 'rk-row__rank'));
    const amt = el('span', 'rk-row__amt');
    amt.append(rkCount(el('span', 'rk-row__vol'), f.volumen, d), rkUnit('rk-row__unit'));
    li.append(el('span', 'rk-row__pos', String(f.puesto)), rkAvatar(f.nombre, 'rk-av', f.foto), whoBox, amt, bar);
    list.append(li);
  });
  rkScale(body.escala);
  rkPhotos();
  const msg = document.querySelector('[data-rk-msg]');
  msg.textContent = body.atrasado ? 'El ranking lleva unas horas sin actualizarse. Vuelve a mirar en un rato.' : '';
  msg.hidden = !body.atrasado;
}

async function initRanking() {
  const msg = document.querySelector('[data-rk-msg]');
  if (!msg || !session.get()) return;
  let painted = false;
  const load = async () => {
    try {
      const res = await fetch(API.ranking, { headers: { Authorization: `Bearer ${session.get()}` }, cache: 'no-store' });
      const body = await res.json();
      if (body.code === 'no_session') return logout(true);
      if (!body.ok) throw new Error(body.code || 'error');
      rkPaint(body, !painted);
      painted = true;
    } catch (err) {
      logWeb('ranking', err);
      if (painted) return; // ya hay un ranking pintado
      msg.textContent = 'No hemos podido cargar el ranking. Inténtalo en unos minutos.';
      msg.hidden = false;
    }
  };
  await load();
  setInterval(() => {
    if (document.visibilityState === 'visible') load();
  }, RK_REFRESH_MS);
}

/* ==========================================================================
   Academia: módulos con clases en vídeo (YouTube, sin cookies). La lista llega
   de /api/academia solo con sesión. Las clases vistas se guardan en este
   navegador, por UID.
   ========================================================================== */
const ac = { modules: [], lessons: [], current: null, seen: new Set() };
const acKey = () => `xz_academia:${sessionUid()}`;

function acLoad() {
  try {
    const data = JSON.parse(localStorage.getItem(acKey()) || '{}');
    ac.seen = new Set(Array.isArray(data.vistas) ? data.vistas : []);
    return typeof data.ultima === 'string' ? data.ultima : null;
  } catch { // sin log: almacenamiento del navegador (privado o lleno)
    return null;
  }
}

function acSave() {
  try {
    localStorage.setItem(acKey(), JSON.stringify({ vistas: [...ac.seen], ultima: ac.current?.id || null }));
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
}

// Miniatura con botón de play; el vídeo se carga al pulsar (la página va más ligera).
function acPlayer(lesson, autoplay) {
  const box = document.querySelector('[data-ac-player]');
  box.replaceChildren();
  if (autoplay) {
    const frame = document.createElement('iframe');
    frame.src = `https://www.youtube-nocookie.com/embed/${lesson.youtube}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
    frame.title = lesson.titulo;
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    box.append(frame);
    return;
  }
  const play = el('button', 'ac__poster');
  play.type = 'button';
  play.setAttribute('aria-label', `Ver la clase: ${lesson.titulo}`);
  const img = el('img');
  img.src = `https://i.ytimg.com/vi/${lesson.youtube}/hqdefault.jpg`;
  img.alt = '';
  img.loading = 'lazy';
  const btn = el('span', 'ac__play');
  btn.append(icon('i-play'));
  play.append(img, btn);
  play.addEventListener('click', () => acPlayer(lesson, true));
  box.append(play);
}

function acRender() {
  const lesson = ac.current;
  const index = ac.lessons.indexOf(lesson);
  setText('[data-ac-module]', `${lesson.modulo} · Capítulo ${lesson.numero} de ${lesson.total}${lesson.duracion ? ` · ${lesson.duracion}` : ''}`);
  setText('[data-ac-title]', lesson.titulo);
  setText('[data-ac-text]', lesson.descripcion);
  const seen = ac.seen.has(lesson.id);
  const done = document.querySelector('[data-ac-done]');
  done.setAttribute('aria-pressed', String(seen));
  done.classList.toggle('is-on', seen);
  done.querySelector('span').textContent = seen ? 'Vista' : 'Marcar como vista';
  const next = document.querySelector('[data-ac-next]');
  next.hidden = index === ac.lessons.length - 1;

  const total = ac.lessons.length;
  const count = ac.lessons.filter((l) => ac.seen.has(l.id)).length;
  setText('[data-ac-count]', `${count} de ${total}`);
  document.querySelector('[data-ac-bar]').style.width = `${total ? (count / total) * 100 : 0}%`;

  const list = document.querySelector('[data-ac-modules]');
  list.replaceChildren();
  for (const mod of ac.modules) {
    const box = el('section', 'ac-mod');
    const head = el('header', 'ac-mod__head');
    const seenHere = mod.clases.filter((c) => ac.seen.has(c.id)).length;
    head.append(el('h3', '', mod.titulo), el('span', seenHere === mod.clases.length ? 'is-done' : '', `${seenHere}/${mod.clases.length}`));
    box.append(head);
    if (mod.descripcion) box.append(el('p', 'ac-mod__text', mod.descripcion));
    const ol = el('ol', 'ac-mod__list');
    mod.clases.forEach((c, i) => {
      const item = ac.lessons.find((l) => l.id === c.id);
      const li = el('li');
      const b = el('button', `ac-lesson${ac.seen.has(c.id) ? ' is-seen' : ''}`);
      b.type = 'button';
      if (item === lesson) b.setAttribute('aria-current', 'true');
      const mark = el('span', 'ac-lesson__num', ac.seen.has(c.id) ? '' : String(i + 1));
      if (ac.seen.has(c.id)) mark.append(icon('i-check'));
      const name = el('span', 'ac-lesson__name', c.titulo);
      b.append(mark, name);
      if (c.duracion) b.append(el('small', 'ac-lesson__time', c.duracion));
      b.addEventListener('click', () => acOpen(item, { scroll: true }));
      li.append(b);
      ol.append(li);
    });
    box.append(ol);
    list.append(box);
  }
}

function acOpen(lesson, { scroll = false, autoplay = false } = {}) {
  ac.current = lesson;
  acSave();
  acPlayer(lesson, autoplay);
  acRender();
  if (scroll && window.matchMedia('(max-width: 1020px)').matches) document.querySelector('[data-ac-player]').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function initAcademia() {
  const msg = document.querySelector('[data-ac-msg]');
  if (!msg || !session.get()) return;
  let modules;
  try {
    const body = await apiJson(API.academia, 30 * 60_000);
    if (body.code === 'no_session') return logout(true);
    if (!body.ok) throw new Error(body.code);
    modules = body.modulos;
  } catch (err) {
    logWeb('academia', err);
    msg.textContent = err.message === 'no_deposit' ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} para desbloquear la academia.` : 'No hemos podido cargar la academia. Inténtalo en unos minutos.';
    return;
  }
  msg.hidden = true;
  if (!modules.length) {
    document.querySelector('[data-ac-empty]').hidden = false;
    return;
  }
  ac.modules = modules;
  ac.lessons = modules.flatMap((m) => m.clases.map((c, i) => ({ ...c, modulo: m.titulo, numero: i + 1, total: m.clases.length })));
  const last = acLoad();
  const start = ac.lessons.find((l) => l.id === last) || ac.lessons.find((l) => !ac.seen.has(l.id)) || ac.lessons[0];
  document.querySelector('[data-ac]').hidden = false;

  document.querySelector('[data-ac-done]').addEventListener('click', () => {
    const id = ac.current.id;
    if (ac.seen.has(id)) ac.seen.delete(id);
    else ac.seen.add(id);
    acSave();
    acRender();
  });
  // Siguiente: da la clase actual por vista y abre la siguiente.
  document.querySelector('[data-ac-next]').addEventListener('click', () => {
    const next = ac.lessons[ac.lessons.indexOf(ac.current) + 1];
    if (!next) return;
    ac.seen.add(ac.current.id);
    acOpen(next, { scroll: true, autoplay: true });
  });
  acOpen(start);
}

/* ==========================================================================
   Pestaña Gráfico (/socios/tradingview/), con dos modos:
   - XZ Scalping (por defecto, en 1 minuto): velas e indicador «XZ TRADERS
     Scalping 1m/5m» calculados en la API (/api/mercado/scalping: la lógica no
     está en la web), pintados con TradingView Lightweight Charts
     (assets/vendor): banda EMA 9/21, cruces, zona TP/SL de la última
     operación con su resultado y la operación abierta. Se actualiza cada 15 s
     (1m) o 30 s (5m) mientras la pestaña está a la vista.
   - TradingView: el gráfico oficial («Advanced Chart») en un iframe de
     tradingview-widget.com, con los futuros perpetuos de LBANK. Sin el script
     de TradingView en la página, así no puede leer la sesión del socio.
   La moneda y la temporalidad de TradingView se guardan en el navegador; el
   modo XZ Scalping en 1 minuto es siempre el de entrada.
   ========================================================================== */
const TV_KEY = 'xz_tv';
// Monedas de los gráficos (la API tiene la misma lista: src/monedas.js). Las 5
// primeras van en botones; el resto, en el desplegable «Más monedas».
const XZ_COINS = [
  'BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'ADA', 'TRX', 'LINK', 'AVAX', 'SUI', 'LTC',
  'DOT', 'BCH', 'NEAR', 'APT', 'UNI', 'PEPE', 'SHIB', 'WIF', 'ARB', 'OP', 'ATOM', 'ETC',
  'FIL', 'INJ', 'HYPE', 'ENA', 'AAVE', 'XLM', 'HBAR', 'ONDO', 'TAO', 'TIA', 'ZEC', 'WLD',
];
const XZ_QUICK = XZ_COINS.slice(0, 5);
const TV_COINS = XZ_COINS;
// En BingX, PEPE y SHIB cotizan por 1.000 unidades en TradingView.
const TV_BINGX_SYMBOL = { PEPE: '1000PEPE', SHIB: '1000SHIB' };

// Decimales del precio según su tamaño (BTC 1, ETH 2, XRP 4, DOGE 5, PEPE 9…).
const decimalsFor = (p) => (p >= 1000 ? 1 : p >= 100 ? 2 : p >= 10 ? 3 : p >= 1 ? 4 : Math.min(10, Math.ceil(-Math.log10(p)) + 3));

/* Botones de moneda + desplegable «Más monedas». Al elegir una del
   desplegable se añade su botón (data-<attr>) y se pulsa, así cada página
   sigue con su manejador de siempre. ensureCoin pone el botón de una moneda
   guardada que no está entre las rápidas. */
function coinChip(group, attr, coin) {
  const key = attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  let chip = [...group.querySelectorAll(`[${attr}]`)].find((b) => b.dataset[key] === coin);
  if (chip) return chip;
  group.querySelector('.is-extra')?.remove();
  chip = el('button', 'is-extra', coin);
  chip.type = 'button';
  chip.setAttribute(attr, coin);
  group.querySelector('.coin-more')?.before(chip);
  return chip;
}

function initCoinMore(group, attr) {
  if (!group || group.querySelector('.coin-more')) return;
  const select = el('select', 'coin-more');
  select.setAttribute('aria-label', 'Más monedas');
  const first = el('option', '', 'Más monedas');
  first.value = '';
  select.append(first, ...XZ_COINS.filter((c) => !XZ_QUICK.includes(c)).map((c) => {
    const o = el('option', '', c);
    o.value = c;
    return o;
  }));
  group.append(select);
  select.addEventListener('change', () => {
    const coin = select.value;
    select.value = '';
    if (coin) coinChip(group, attr, coin).click();
  });
}
const TV_INTERVALS = ['1', '5', '15', '60', '240', 'D'];
// La misma página sirve para el Intradía 1H (/socios/intradia/): otro indicador
// (XZ TRADERS Señales, /api/mercado/intradia) en velas de 1 hora.
const IS_INTRADIA = document.body.dataset.page === 'intradia';
const XZ_TFS = IS_INTRADIA ? ['60'] : ['1', '5'];
const XZ_REFRESH = { 1: 15_000, 5: 30_000, 60: 60_000 };
const XZ_DECIMALS = { BTC: 1, ETH: 2, SOL: 2, XRP: 4, DOGE: 5 };
const XZ_UP = '#00C853';
const XZ_DOWN = '#FF1744';
const XZ_BG = '#08080b';

function tvUrl({ coin, interval }) {
  let timezone = 'Europe/Madrid';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
  } catch { /* sin log: navegador sin zona horaria: se usa la de Madrid */ }
  const config = {
    autosize: true,
    symbol: IS_BINGX ? `BINGX:${TV_BINGX_SYMBOL[coin] || coin}USDT.P` : `LBANK:${coin}USDT.P`,
    interval,
    timezone,
    theme: 'dark',
    style: '1',
    locale: 'es',
    backgroundColor: 'rgba(8, 8, 11, 1)',
    gridColor: 'rgba(255, 255, 255, 0.04)',
    allow_symbol_change: true,
    hide_side_toolbar: false,
    withdateranges: true,
    save_image: true,
    calendar: false,
    support_host: 'https://www.tradingview.com',
  };
  return `https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=es#${encodeURIComponent(JSON.stringify(config))}`;
}

// Lo que dibuja el indicador encima de las velas: la banda entre las EMAs y las
// zonas TP/SL (detrás de las velas); los cruces y el ✓ / ✗ (delante).
class XzPrimitive {
  constructor() {
    this.d = null;
    this.views = [
      { zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this.drawBack(target) }) },
      { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.drawTop(target) }) },
    ];
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart;
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.chart = null;
  }

  paneViews() {
    return this.views;
  }

  set(d) {
    this.d = d;
    this.requestUpdate?.();
  }

  x(i) {
    return this.chart.timeScale().logicalToCoordinate(i);
  }

  y(price) {
    return this.series.priceToCoordinate(price);
  }

  visible() {
    const range = this.chart?.timeScale().getVisibleLogicalRange();
    if (!this.d || !range) return null;
    return { from: Math.max(0, Math.floor(range.from) - 2), to: Math.min(this.d.n - 1, Math.ceil(range.to) + 2) };
  }

  drawBack(target) {
    const v = this.visible();
    if (!v) return;
    const { emaR, emaL, ops } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      // Banda EMA
      const top = [];
      const bottom = [];
      for (let i = v.from; i <= v.to; i++) {
        if (emaR[i] == null || emaL[i] == null) continue;
        const x = this.x(i);
        const a = this.y(emaR[i]);
        const b = this.y(emaL[i]);
        if (x === null || a === null || b === null) continue;
        top.push([x, a]);
        bottom.push([x, b]);
      }
      if (top.length > 1) {
        ctx.beginPath();
        top.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        for (let k = bottom.length - 1; k >= 0; k--) ctx.lineTo(bottom[k][0], bottom[k][1]);
        ctx.closePath();
        ctx.fillStyle = 'rgba(150, 150, 160, 0.1)';
        ctx.fill();
      }
      // Zonas TP / SL (como la herramienta de posición)
      for (const op of ops) {
        const x1 = this.x(op.i0);
        const x2 = this.x(op.i1);
        const yE = this.y(op.entrada);
        const yTP = this.y(op.tp);
        const ySL = this.y(op.sl);
        if ([x1, x2, yE, yTP, ySL].includes(null)) continue;
        for (const [yy, fill, line] of [
          [yTP, 'rgba(0, 200, 83, 0.15)', 'rgba(0, 200, 83, 0.45)'],
          [ySL, 'rgba(255, 23, 68, 0.15)', 'rgba(255, 23, 68, 0.45)'],
        ]) {
          const yTop = Math.min(yE, yy);
          const h = Math.abs(yE - yy);
          ctx.fillStyle = fill;
          ctx.fillRect(x1, yTop, Math.max(2, x2 - x1), h);
          ctx.strokeStyle = line;
          ctx.lineWidth = 1;
          ctx.strokeRect(x1 + 0.5, yTop + 0.5, Math.max(2, x2 - x1) - 1, h - 1);
        }
      }
    });
  }

  drawTop(target) {
    const v = this.visible();
    if (!v) return;
    const { cruces, ops } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const diamond = (cx, cy, r, color) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx + r, cy);
        ctx.lineTo(cx, cy + r);
        ctx.lineTo(cx - r, cy);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      };
      for (const c of cruces) {
        if (c.i < v.from || c.i > v.to) continue;
        const x = this.x(c.i);
        const y = this.y(c.precio);
        if (x === null || y === null) continue;
        diamond(x, y, 6.5, XZ_BG); // borde del color del fondo
        diamond(x, y, 4.5, c.alcista ? XZ_UP : XZ_DOWN);
      }
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (const op of ops) {
        if (!op.resultado || op.iRes === null) continue;
        const x = this.x(op.iRes);
        const y = this.y(op.maxResultado);
        if (x === null || y === null) continue;
        ctx.fillStyle = op.resultado === 'tp' ? XZ_UP : XZ_DOWN;
        ctx.fillText(op.resultado === 'tp' ? '✓' : '✗', x, y - 6);
      }
    });
  }
}

const xz = { chart: null, candles: null, emaR: null, emaL: null, prim: null, key: '', seq: 0, timer: null, active: false, state: null };

/* Intradía 1H: la última operación como la herramienta de posición de
   TradingView (zonas TP1, TP2 y SL de 18 velas, con la entrada y sus precios
   a la derecha), las señales LONG / SHORT de todas las velas y los checks
   (✔ TP1 o ✖ SL, lo que toque antes; ✔ TP2). */
class IdPrimitive extends XzPrimitive {
  drawBack(target) {
    const v = this.visible();
    const u = this.d?.ultima;
    if (!v || !u) return;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const x1 = this.x(u.i0);
      const x2 = this.x(u.i1);
      const yE = this.y(u.entrada);
      if ([x1, x2, yE].includes(null)) return;
      const w = Math.max(2, x2 - x1);
      for (const [from, to, fill] of [
        [u.entrada, u.tp, 'rgba(48, 212, 83, 0.16)'],
        [u.tp, u.tp2, 'rgba(48, 212, 83, 0.08)'],
        [u.entrada, u.sl, 'rgba(241, 64, 64, 0.16)'],
      ]) {
        const a = this.y(from);
        const b = this.y(to);
        if (a === null || b === null) continue;
        ctx.fillStyle = fill;
        ctx.fillRect(x1, Math.min(a, b), w, Math.abs(a - b));
      }
      ctx.strokeStyle = 'rgba(160, 160, 170, 0.9)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x1, yE);
      ctx.lineTo(x2, yE);
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  drawTop(target) {
    const v = this.visible();
    if (!v) return;
    const { senales, ultima: u, bars, coin } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.textAlign = 'center';
      // Señales: triángulo bajo la vela (LONG) o sobre ella (SHORT), con su texto.
      for (const sg of senales) {
        if (sg.i < v.from || sg.i > v.to) continue;
        const bar = bars[sg.i];
        const x = this.x(sg.i);
        const y = this.y(sg.dir === 1 ? bar.low : bar.high);
        if (!bar || x === null || y === null) continue;
        const color = sg.dir === 1 ? '#30d453' : '#f14040';
        const tip = sg.dir === 1 ? y + 6 : y - 6;
        const base = sg.dir === 1 ? tip + 9 : tip - 9;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, tip);
        ctx.lineTo(x + 6, base);
        ctx.lineTo(x - 6, base);
        ctx.closePath();
        ctx.fill();
        ctx.font = '700 10.5px system-ui, sans-serif';
        ctx.textBaseline = sg.dir === 1 ? 'top' : 'bottom';
        ctx.fillText(sg.dir === 1 ? 'LONG' : 'SHORT', x, sg.dir === 1 ? base + 3 : base - 3);
      }
      if (!u) return;
      // Precios a la derecha de la caja (como las etiquetas del script).
      const x2 = this.x(u.i1);
      if (x2 !== null) {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        for (const [label, price, bg, fg] of [
          ['TP2', u.tp2, 'rgba(48, 212, 83, 0.7)', '#000'],
          ['TP1', u.tp, '#30d453', '#000'],
          ['ENTRADA', u.entrada, 'rgba(255, 235, 59, 0.85)', '#000'],
          ['SL', u.sl, '#f14040', '#fff'],
        ]) {
          const y = this.y(price);
          if (y === null) continue;
          const text = `${label}: ${xzPrice(price, coin)}$`;
          const w = ctx.measureText(text).width + 12;
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.moveTo(x2, y);
          ctx.lineTo(x2 + 6, y - 9);
          ctx.lineTo(x2 + 6 + w, y - 9);
          ctx.lineTo(x2 + 6 + w, y + 9);
          ctx.lineTo(x2 + 6, y + 9);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = fg;
          ctx.fillText(text, x2 + 12, y + 0.5);
        }
      }
      // Checks: ✔ verde (TP1, TP2) o ✖ rojo (SL), en el precio tocado.
      ctx.textAlign = 'center';
      ctx.font = '700 12px system-ui, sans-serif';
      for (const [i, price, good] of [
        [u.iTp1, u.tp, true],
        [u.iSl, u.sl, false],
        [u.iTp2, u.tp2, true],
      ]) {
        if (i === null) continue;
        const x = this.x(i);
        const y = this.y(price);
        if (x === null || y === null) continue;
        ctx.fillStyle = good ? '#16a34a' : '#dc2626';
        ctx.beginPath();
        ctx.roundRect(x - 10, y - 10, 20, 20, 5);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.textBaseline = 'middle';
        ctx.fillText(good ? '✔' : '✖', x, y + 1);
      }
    });
  }
}

/* Herramientas de dibujo en los gráficos XZ Scalping e XZ Señales (lo pidió el
   dueño el 29-12-2026: «las herramientas de pintar, líneas, etc. que tiene
   TradingView»). Encima de las velas, como otra capa (DrawPrimitive): línea de
   tendencia, horizontal, vertical, rectángulo, Fibonacci, medir, pincel y
   texto, con color, deshacer y borrar. Cada punto se guarda como hora de vela
   y precio, así se queda en su sitio al moverse el gráfico o llegar velas
   nuevas. Se guardan en este navegador, por página, moneda y temporalidad
   (localStorage, xz_dibujos:…). En la pestaña TradingView no hace falta: el
   widget ya trae las suyas. */
const DRAW_TOOLS = [
  ['cursor', 'Cursor (mover el gráfico y elegir un dibujo)', 'M6 3l12 9-5.5 1.2L16 20l-2.6 1.2-2.6-6.6L6 18z'],
  ['tendencia', 'Línea de tendencia', 'M5 19L19 5M5 19m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M19 5m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
  ['horizontal', 'Línea horizontal', 'M3 12h18M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
  ['vertical', 'Línea vertical', 'M12 3v18M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
  ['rectangulo', 'Rectángulo', 'M4 6h16v12H4z'],
  ['fibo', 'Retroceso de Fibonacci', 'M3 5h18M3 9.7h18M3 14.3h18M3 19h18M6 19L18 5'],
  ['medir', 'Medir (% y velas)', 'M4 20V4M4 20h16M8 16l3-4 3 2 5-7'],
  ['pincel', 'Pincel', 'M3 16c2.5-6 5 5 8-1s5-7 10-2'],
  ['texto', 'Texto', 'M5 6V4h14v2M12 4v16M9 20h6'],
];
const DRAW_COLORS = ['#f5c542', '#22c98a', '#f05252', '#5b9cff', '#ffffff', '#b48cff'];
const DRAW_MAX = 100; // dibujos por gráfico
const BRUSH_MAX = 400; // puntos por trazo de pincel
const TEXT_MAX = 60;
const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const DRAW_HIT = 8; // px para elegir un dibujo con el dedo o el ratón
const draw = { tool: 'cursor', color: DRAW_COLORS[0], list: [], pending: null, selected: null, history: [], key: '', prim: null, t0: 0, tf: 60 };

const drawKey = () => `xz_dibujos:${PAGE}:${xz.state?.coin}:${xz.state?.xzTf}`;

// Limpia lo guardado (podría venir roto o tocado a mano): solo lo que sabemos pintar.
function drawClean(list) {
  if (!Array.isArray(list)) return [];
  const pt = (p) => p && Number.isFinite(p.t) && Number.isFinite(p.p) && { t: p.t, p: p.p };
  const out = [];
  for (const d of list.slice(0, DRAW_MAX)) {
    if (!d || !DRAW_TOOLS.some(([k]) => k === d.tipo) || d.tipo === 'cursor') continue;
    const c = { id: String(d.id || Math.random()).slice(0, 20), tipo: d.tipo, color: DRAW_COLORS.includes(d.color) ? d.color : DRAW_COLORS[0], a: pt(d.a) };
    if (!c.a) continue;
    if (['tendencia', 'rectangulo', 'fibo', 'medir'].includes(d.tipo)) {
      c.b = pt(d.b);
      if (!c.b) continue;
    }
    if (d.tipo === 'pincel') {
      c.pts = (Array.isArray(d.pts) ? d.pts : []).slice(0, BRUSH_MAX).map(pt).filter(Boolean);
      if (c.pts.length < 2) continue;
    }
    if (d.tipo === 'texto') {
      c.texto = typeof d.texto === 'string' ? d.texto.slice(0, TEXT_MAX) : '';
      if (!c.texto.trim()) continue;
    }
    out.push(c);
  }
  return out;
}

function drawLoad() {
  const key = drawKey();
  if (key === draw.key) return;
  draw.key = key;
  draw.pending = null;
  draw.selected = null;
  draw.history = [];
  let raw = null;
  try {
    raw = localStorage.getItem(key);
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  try {
    draw.list = raw ? drawClean(JSON.parse(raw)) : [];
  } catch (err) {
    logWeb('dibujos guardados', err);
    draw.list = [];
  }
  drawUpdate();
}

function drawSave() {
  try {
    if (draw.list.length) localStorage.setItem(draw.key, JSON.stringify(draw.list));
    else localStorage.removeItem(draw.key);
  } catch { /* sin log: almacenamiento del navegador (privado o lleno): se ven, pero no se guardan */ }
}

// Antes de cada cambio, una copia para «Deshacer» (las 30 últimas).
function drawChange(fn) {
  draw.history.push(JSON.stringify(draw.list));
  if (draw.history.length > 30) draw.history.shift();
  fn();
  draw.list = draw.list.slice(-DRAW_MAX);
  drawSave();
  drawUpdate();
}

function drawUpdate() {
  draw.prim?.requestUpdate?.();
  const bar = document.querySelector('[data-xz-draw]');
  if (!bar) return;
  bar.querySelectorAll('[data-draw-tool]').forEach((b) => {
    const on = b.dataset.drawTool === draw.tool;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  bar.querySelector('[data-draw-color] i')?.style.setProperty('background', draw.color);
  const undo = bar.querySelector('[data-draw-undo]');
  if (undo) undo.disabled = !draw.history.length;
  const del = bar.querySelector('[data-draw-delete]');
  if (del) del.disabled = !draw.selected;
  const all = bar.querySelector('[data-draw-clear]');
  if (all) all.disabled = !draw.list.length;
  document.querySelector('[data-xz-chart]')?.classList.toggle('is-drawing', draw.tool !== 'cursor');
}

// Hora de vela y precio ↔ píxeles del gráfico (las velas van seguidas, sin huecos).
function drawX(t) {
  return xz.chart ? xz.chart.timeScale().logicalToCoordinate((t - draw.t0) / draw.tf) : null;
}
function drawY(p) {
  return xz.candles ? xz.candles.priceToCoordinate(p) : null;
}
function drawPoint(x, y, snap = true) {
  const l = xz.chart?.timeScale().coordinateToLogical(x);
  const p = xz.candles?.coordinateToPrice(y);
  if (l === null || l === undefined || p === null || p === undefined || !Number.isFinite(p)) return null;
  return { t: draw.t0 + (snap ? Math.round(l) : l) * draw.tf, p };
}

class DrawPrimitive {
  constructor() {
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (target) => this.paint(target) }) }];
  }

  attached({ requestUpdate }) {
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.requestUpdate = null;
  }

  paneViews() {
    return this.views;
  }

  paint(target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const items = draw.pending ? [...draw.list, draw.pending] : draw.list;
      for (const d of items) drawOne(ctx, d, mediaSize, d.id === draw.selected);
    });
  }
}

function drawOne(ctx, d, size, selected) {
  const coin = xz.state?.coin;
  const xa = drawX(d.a.t);
  const ya = drawY(d.a.p);
  const xb = d.b ? drawX(d.b.t) : null;
  const yb = d.b ? drawY(d.b.p) : null;
  if (xa === null && ya === null) return;
  ctx.save();
  ctx.strokeStyle = d.color;
  ctx.fillStyle = d.color;
  ctx.lineWidth = selected ? 2.5 : 1.5;
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  const tag = (text, x, y, align = 'left') => {
    ctx.textAlign = align;
    const w = ctx.measureText(text).width + 8;
    const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    ctx.fillStyle = 'rgba(8, 8, 11, 0.85)';
    ctx.fillRect(left, y - 9, w, 18);
    ctx.fillStyle = d.color;
    ctx.fillText(text, align === 'right' ? x - 4 : align === 'center' ? x : x + 4, y + 0.5);
  };
  const handles = (pts) => {
    if (!selected) return;
    for (const [x, y] of pts) {
      if (x === null || y === null) continue;
      ctx.fillStyle = '#08080b';
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  };
  if (d.tipo === 'tendencia' && ![xa, ya, xb, yb].includes(null)) {
    line(xa, ya, xb, yb);
    handles([[xa, ya], [xb, yb]]);
  } else if (d.tipo === 'horizontal' && ya !== null) {
    line(0, ya, size.width, ya);
    tag(xzPrice(d.a.p, coin), size.width - 2, ya, 'right');
  } else if (d.tipo === 'vertical' && xa !== null) {
    line(xa, 0, xa, size.height);
  } else if ((d.tipo === 'rectangulo' || d.tipo === 'medir') && ![xa, ya, xb, yb].includes(null)) {
    const up = d.b.p >= d.a.p;
    const color = d.tipo === 'medir' ? (up ? '#22c98a' : '#f05252') : d.color;
    ctx.strokeStyle = color;
    ctx.fillStyle = `${color}22`;
    ctx.fillRect(Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya));
    ctx.strokeRect(Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya));
    if (d.tipo === 'medir') {
      const pct = ((d.b.p - d.a.p) / d.a.p) * 100;
      const bars = Math.round(Math.abs(d.b.t - d.a.t) / draw.tf);
      d = { ...d, color };
      ctx.fillStyle = color;
      const text = `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toLocaleString('es-ES', { maximumFractionDigits: 2 })} % · ${bars} vela${bars === 1 ? '' : 's'}`;
      ctx.textAlign = 'center';
      const w = ctx.measureText(text).width + 12;
      const cx = (xa + xb) / 2;
      const ty = up ? Math.min(ya, yb) - 14 : Math.max(ya, yb) + 14;
      ctx.fillRect(cx - w / 2, ty - 10, w, 20);
      ctx.fillStyle = '#08080b';
      ctx.fillText(text, cx, ty + 0.5);
    }
    handles([[xa, ya], [xb, yb]]);
  } else if (d.tipo === 'fibo' && ![xa, ya, xb, yb].includes(null)) {
    const left = Math.min(xa, xb);
    const right = Math.max(xa, xb);
    FIB_LEVELS.forEach((lvl, i) => {
      const price = d.b.p + (d.a.p - d.b.p) * lvl;
      const y = drawY(price);
      if (y === null) return;
      const next = FIB_LEVELS[i + 1];
      if (next !== undefined) {
        const y2 = drawY(d.b.p + (d.a.p - d.b.p) * next);
        if (y2 !== null) {
          ctx.fillStyle = `${d.color}${i % 2 ? '14' : '0d'}`;
          ctx.fillRect(left, Math.min(y, y2), right - left, Math.abs(y2 - y));
        }
      }
      ctx.globalAlpha = lvl === 0.5 || lvl === 0.618 ? 1 : 0.75;
      line(left, y, right, y);
      ctx.globalAlpha = 1;
      tag(`${String(lvl).replace('.', ',')} (${xzPrice(price, coin)})`, left - 4, y, 'right');
    });
    ctx.setLineDash([4, 4]);
    line(xa, ya, xb, yb);
    ctx.setLineDash([]);
    handles([[xa, ya], [xb, yb]]);
  } else if (d.tipo === 'pincel' && d.pts?.length > 1) {
    ctx.lineWidth = selected ? 3 : 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    let started = false;
    for (const q of d.pts) {
      const x = drawX(q.t);
      const y = drawY(q.p);
      if (x === null || y === null) continue;
      if (started) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      started = true;
    }
    ctx.stroke();
  } else if (d.tipo === 'texto' && xa !== null && ya !== null) {
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(d.texto, xa, ya);
    if (selected) {
      const w = ctx.measureText(d.texto).width;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(xa - 4, ya - 11, w + 8, 22);
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

// ¿Qué dibujo hay en (x, y)? El de encima primero. null si ninguno.
function drawHit(x, y) {
  const near = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const k = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    return Math.hypot(px - (ax + k * dx), py - (ay + k * dy)) <= DRAW_HIT;
  };
  const inside = (ax, ay, bx, by) => x >= Math.min(ax, bx) - DRAW_HIT && x <= Math.max(ax, bx) + DRAW_HIT && y >= Math.min(ay, by) - DRAW_HIT && y <= Math.max(ay, by) + DRAW_HIT;
  for (const d of [...draw.list].reverse()) {
    const xa = drawX(d.a.t);
    const ya = drawY(d.a.p);
    const xb = d.b ? drawX(d.b.t) : null;
    const yb = d.b ? drawY(d.b.p) : null;
    if (d.tipo === 'tendencia' && ![xa, ya, xb, yb].includes(null) && near(x, y, xa, ya, xb, yb)) return d.id;
    if (d.tipo === 'horizontal' && ya !== null && Math.abs(y - ya) <= DRAW_HIT) return d.id;
    if (d.tipo === 'vertical' && xa !== null && Math.abs(x - xa) <= DRAW_HIT) return d.id;
    if (['rectangulo', 'medir', 'fibo'].includes(d.tipo) && ![xa, ya, xb, yb].includes(null) && inside(xa, ya, xb, yb)) return d.id;
    if (d.tipo === 'texto' && xa !== null && ya !== null && x >= xa - 4 && x <= xa + d.texto.length * 8 + 4 && Math.abs(y - ya) <= 12) return d.id;
    if (d.tipo === 'pincel') {
      const pts = d.pts.map((q) => [drawX(q.t), drawY(q.p)]).filter(([px, py]) => px !== null && py !== null);
      for (let i = 1; i < pts.length; i++) if (near(x, y, ...pts[i - 1], ...pts[i])) return d.id;
    }
  }
  return null;
}

function drawSetTool(tool) {
  draw.tool = tool;
  draw.pending = null;
  // Mientras se dibuja, el gráfico no se mueve con el dedo ni la rueda.
  const free = tool === 'cursor';
  xz.chart?.applyOptions({ handleScroll: free, handleScale: free });
  drawUpdate();
}

function drawFinish(d) {
  draw.pending = null;
  drawChange(() => draw.list.push(d));
  draw.selected = d.id;
  drawSetTool('cursor');
}

function drawSelect(id) {
  draw.selected = id;
  drawUpdate();
}

function drawDelete() {
  if (!draw.selected) return;
  const id = draw.selected;
  draw.selected = null;
  drawChange(() => (draw.list = draw.list.filter((d) => d.id !== id)));
}

function drawInit(box) {
  const bar = document.querySelector('[data-xz-draw]');
  if (!bar || bar.childElementCount) return;
  draw.prim = new DrawPrimitive();
  xz.candles.attachPrimitive(draw.prim);
  const svg = (path) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', path);
    s.append(p);
    return s;
  };
  const button = (cls, label, data, icon) => {
    const b = el('button', `xzd__btn ${cls}`);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.dataset[data[0]] = data[1];
    if (icon) b.append(icon);
    return b;
  };
  for (const [key, label, path] of DRAW_TOOLS) bar.append(button('', label, ['drawTool', key], svg(path)));
  bar.append(el('span', 'xzd__sep'));
  const color = button('xzd__color', 'Color', ['drawColor', ''], el('i'));
  const undo = button('', 'Deshacer', ['drawUndo', ''], svg('M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4'));
  const del = button('', 'Borrar el dibujo elegido', ['drawDelete', ''], svg('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'));
  const clear = button('xzd__clear', 'Borrar todos los dibujos de este gráfico', ['drawClear', ''], null);
  clear.textContent = 'Borrar todo';
  bar.append(color, undo, del, clear);

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('drawTool' in b.dataset) return drawSetTool(b.dataset.drawTool === draw.tool ? 'cursor' : b.dataset.drawTool);
    if ('drawColor' in b.dataset) {
      draw.color = DRAW_COLORS[(DRAW_COLORS.indexOf(draw.color) + 1) % DRAW_COLORS.length];
      // Con un dibujo elegido, también le cambia el color.
      const sel = draw.list.find((d) => d.id === draw.selected);
      if (sel) drawChange(() => (sel.color = draw.color));
      else drawUpdate();
      return;
    }
    if ('drawUndo' in b.dataset && draw.history.length) {
      draw.list = drawClean(JSON.parse(draw.history.pop()));
      draw.selected = null;
      drawSave();
      return drawUpdate();
    }
    if ('drawDelete' in b.dataset) return drawDelete();
    if ('drawClear' in b.dataset && draw.list.length && window.confirm('¿Borrar todos los dibujos de este gráfico?')) {
      draw.selected = null;
      drawChange(() => (draw.list = []));
    }
  });

  // Elegir un dibujo con el cursor (un toque o clic encima).
  xz.chart.subscribeClick((param) => {
    if (draw.tool !== 'cursor' || !param.point) return;
    drawSelect(drawHit(param.point.x, param.point.y));
  });
  document.addEventListener('keydown', (e) => {
    if (!draw.selected || !['Delete', 'Backspace'].includes(e.key) || e.target.closest?.('input, textarea')) return;
    e.preventDefault();
    drawDelete();
  });

  // Dibujar: se capturan los toques antes que el gráfico (fase de captura).
  const at = (e) => {
    const r = box.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (x < 0 || y < 0 || x > xz.chart.timeScale().width()) return null;
    return { x, y };
  };
  const make = (tipo, a, b) => ({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, tipo, color: draw.color, a, ...(b ? { b } : {}) });
  let down = null; // dónde empezó el toque (para distinguir clic de arrastre)
  box.addEventListener('pointerdown', (e) => {
    if (draw.tool === 'cursor') return;
    const pos = at(e);
    if (!pos) return;
    e.preventDefault();
    e.stopPropagation();
    const p = drawPoint(pos.x, pos.y, draw.tool !== 'pincel');
    if (!p) return;
    try {
      box.setPointerCapture(e.pointerId);
    } catch { /* sin log: el navegador no deja capturar el puntero: se dibuja igual */ }
    if (draw.tool === 'horizontal' || draw.tool === 'vertical') return drawFinish(make(draw.tool, p));
    if (draw.tool === 'texto') {
      const text = (window.prompt('Texto:') || '').trim().slice(0, TEXT_MAX);
      if (text) drawFinish({ ...make('texto', p), texto: text });
      else drawSetTool('cursor');
      return;
    }
    if (draw.tool === 'pincel') {
      draw.pending = { ...make('pincel', p), pts: [p] };
      down = pos;
      return drawUpdate();
    }
    // Dos puntos: arrastrando, o clic y clic (como TradingView).
    if (draw.pending) return drawFinish({ ...draw.pending, b: p });
    draw.pending = make(draw.tool, p, p);
    down = pos;
    drawUpdate();
  }, true);
  box.addEventListener('pointermove', (e) => {
    if (draw.tool === 'cursor' || !draw.pending) return;
    const pos = at(e);
    if (!pos) return;
    e.stopPropagation();
    const p = drawPoint(pos.x, pos.y, draw.tool !== 'pincel');
    if (!p) return;
    if (draw.pending.tipo === 'pincel') {
      if (down && draw.pending.pts.length < BRUSH_MAX) draw.pending.pts.push(p);
    } else draw.pending.b = p;
    draw.prim?.requestUpdate?.();
  }, true);
  box.addEventListener('pointerup', (e) => {
    if (draw.tool === 'cursor' || !draw.pending) return;
    e.stopPropagation();
    const pos = at(e) || down;
    const moved = down && pos && Math.hypot(pos.x - down.x, pos.y - down.y) > 6;
    down = null;
    if (draw.pending.tipo === 'pincel') {
      if (draw.pending.pts.length > 1) drawFinish(draw.pending);
      else (draw.pending = null), drawUpdate();
      return;
    }
    if (moved) drawFinish(draw.pending);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && draw.tool !== 'cursor') drawSetTool('cursor');
  });
  drawUpdate();
}

function xzCreate(box) {
  const L = window.LightweightCharts;
  if (!L) return false;
  const grid = 'rgba(255, 255, 255, 0.04)';
  xz.chart = L.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: XZ_BG }, textColor: '#a4a4b0', fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)' },
    timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true, secondsVisible: false, rightOffset: 8 },
    crosshair: { mode: L.CrosshairMode.Normal },
    localization: { locale: 'es-ES', priceFormatter: (price) => xzPrice(price, xz.state?.coin) },
  });
  xz.candles = xz.chart.addSeries(L.CandlestickSeries, { upColor: '#22c98a', downColor: '#f05252', borderVisible: false, wickUpColor: '#22c98a', wickDownColor: '#f05252' });
  if (IS_INTRADIA) {
    xz.prim = new IdPrimitive();
    xz.candles.attachPrimitive(xz.prim);
    drawInit(box);
    return true;
  }
  const line = { lineWidth: 1, lineStyle: L.LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
  xz.emaR = xz.chart.addSeries(L.LineSeries, { ...line, color: '#ffffff' });
  xz.emaL = xz.chart.addSeries(L.LineSeries, { ...line, color: '#F5C542' });
  xz.prim = new XzPrimitive();
  xz.candles.attachPrimitive(xz.prim);
  drawInit(box);
  return true;
}

// La hora en la del navegador: Lightweight Charts pinta los tiempos en UTC.
const xzLocal = (sec) => sec - new Date(sec * 1000).getTimezoneOffset() * 60;

function xzPrice(n, coin) {
  const d = XZ_DECIMALS[coin] ?? 2;
  return new Intl.NumberFormat('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
}

function xzReset() {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
  const left = 1440 - (h * 60 + m);
  return `${Math.floor(left / 60)} h ${left % 60} min`;
}

function xzRender(d, fresh) {
  const coin = d.coin;
  if (XZ_DECIMALS[coin] === undefined && d.velas.length) XZ_DECIMALS[coin] = decimalsFor(d.velas.at(-1)[4]);
  const tfSec = d.tf === '5' ? 300 : 60;
  const bars = d.velas.map(([t, o, h, l, c]) => ({ time: xzLocal(t), open: o, high: h, low: l, close: c }));
  const first = d.velas[0][0];
  const index = (t) => Math.round((t - first) / tfSec);
  const dec = XZ_DECIMALS[coin] ?? 2;
  xz.candles.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
  xz.candles.setData(bars);
  Object.assign(draw, { t0: bars[0].time, tf: tfSec });
  drawLoad();
  const lineData = (values) => values.map((v, i) => (v === null ? { time: bars[i].time } : { time: bars[i].time, value: v }));
  xz.emaR.setData(lineData(d.emaR));
  xz.emaL.setData(lineData(d.emaL));
  xz.prim.set({
    n: bars.length,
    emaR: d.emaR,
    emaL: d.emaL,
    cruces: d.cruces.map((c) => ({ ...c, i: index(c.t) })),
    ops: d.ops.map((o) => ({ ...o, i0: index(o.desde), i1: index(o.hasta), iRes: o.tResultado === null ? null : index(o.tResultado) })),
  });
  if (fresh) {
    priceRefit(xz.chart);
    xz.chart.timeScale().setVisibleLogicalRange({ from: bars.length - 140, to: bars.length + 6 });
  }

  // Resumen, como la tabla del indicador
  setText('[data-xz-modo]', d.modo === 'reversion' ? 'Reversión (S-D)' : 'Tendencia (L-V)');
  const op = document.querySelector('[data-xz-op]');
  op.textContent = d.abierta ? `${d.abierta.dir === 1 ? 'COMPRA' : 'VENTA'} ${xzPrice(d.abierta.entrada, coin)} → TP ${xzPrice(d.abierta.tp, coin)} / SL ${xzPrice(d.abierta.sl, coin)}` : '—';
  op.className = d.abierta ? (d.abierta.dir === 1 ? 'is-up' : 'is-down') : '';
  setText('[data-xz-hoy]', `Ops: L${d.stats.hoy.largos}/S${d.stats.hoy.cortos}`);
  setText('[data-xz-hist-label]', `Últimas ${d.horas} h`);
  setText('[data-xz-hist]', `Ops: L${d.stats.total.largos}/S${d.stats.total.cortos}`);
  setText('[data-xz-cfg]', `${d.config.apal}x · TP +${d.config.roeTP}% / SL −${d.config.roeSL}% ROE`);
  setText('[data-xz-reset]', xzReset());
}

/* Al cambiar de moneda (o de temporalidad), la escala de precios vuelve a
   ajustarse sola. Si el socio la había movido o estirado (arrastrando la
   columna de precios o con los dedos), se quedaba con los precios de la moneda
   anterior y las velas nuevas salían fuera del gráfico: BTC (≈90.000) → SOL
   (≈125) se veía vacío hasta recargar (lo avisó el dueño el 31-12-2026). */
function priceRefit(chart) {
  chart.priceScale('right').applyOptions({ autoScale: true });
}

function idRender(d, fresh) {
  const coin = d.coin;
  if (XZ_DECIMALS[coin] === undefined && d.velas.length) XZ_DECIMALS[coin] = decimalsFor(d.velas.at(-1)[4]);
  const tfSec = 3600;
  const bars = d.velas.map(([t, o, h, l, c]) => ({ time: xzLocal(t), open: o, high: h, low: l, close: c }));
  const first = d.velas[0][0];
  const index = (t) => (t === null ? null : Math.round((t - first) / tfSec));
  const dec = XZ_DECIMALS[coin] ?? 2;
  xz.candles.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
  xz.candles.setData(bars);
  Object.assign(draw, { t0: bars[0].time, tf: tfSec });
  drawLoad();
  const u = d.ultima;
  xz.prim.set({
    n: bars.length,
    bars,
    coin,
    senales: d.senales.map((sg) => ({ ...sg, i: index(sg.t) })),
    ultima: u && { ...u, i0: index(u.desde), i1: index(u.hasta), iTp1: index(u.tp1), iSl: index(u.slTocado), iTp2: index(u.tp2Tocado) },
  });
  if (fresh) {
    priceRefit(xz.chart);
    // Las últimas velas (menos en el móvil) y, a la derecha, sitio para la caja y sus precios (~130 px).
    const w = xz.chart.timeScale().width() || 600;
    const n = w < 600 ? 50 : 120;
    const last = bars.length - 1;
    const right = u ? Math.max(0, index(u.hasta) - last) : 0;
    const pad = Math.max(4, (130 * (n + right)) / Math.max(200, w - 130));
    xz.chart.timeScale().setVisibleLogicalRange({ from: last - n, to: last + right + pad });
  }

  // Resumen: la última señal y cómo va, y las de las últimas 24 h y del histórico.
  const op = document.querySelector('[data-id-op]');
  if (u) {
    const estado = u.slTocado ? 'SL ✖' : u.tp2Tocado ? 'TP1 ✔ · TP2 ✔' : u.tp1 ? 'TP1 ✔ · a por el TP2' : 'en curso';
    op.textContent = `${u.dir === 1 ? 'LONG' : 'SHORT'} ${xzPrice(u.entrada, coin)} → TP1 ${xzPrice(u.tp, coin)} · TP2 ${xzPrice(u.tp2, coin)} · SL ${xzPrice(u.sl, coin)} (${estado})`;
    op.className = u.dir === 1 ? 'is-up' : 'is-down';
  } else {
    op.textContent = '—';
    op.className = '';
  }
  setText('[data-id-hoy]', `L${d.stats.hoy.largos}/S${d.stats.hoy.cortos}`);
  setText('[data-id-hist-label]', `Últimos ${d.stats.dias} días`);
  setText('[data-id-hist]', `L${d.stats.largos}/S${d.stats.cortos} · TP1 ✔ ${d.stats.tp1} · SL ✖ ${d.stats.sl} · TP2 ✔ ${d.stats.tp2}`);
}

async function xzLoad() {
  clearTimeout(xz.timer);
  if (!xz.active) return;
  const { coin, xzTf } = xz.state;
  const key = `${coin}:${xzTf}`;
  const fresh = key !== xz.key;
  const msg = document.querySelector('[data-xz-msg]');
  const seq = ++xz.seq;
  if (fresh) {
    msg.hidden = false;
    msg.textContent = 'Cargando el gráfico…';
  }
  try {
    const res = await fetch(`${IS_INTRADIA ? API.intradia : API.scalping}?moneda=${coin}&tf=${xzTf}`, { headers: { Authorization: `Bearer ${session.get()}` } });
    const body = await res.json();
    if (seq !== xz.seq || !xz.active) return; // llegó tarde: ya se pidió otra cosa
    if (body.code === 'no_session') return logout(true);
    if (!body.ok) throw new Error(body.code);
    if (IS_INTRADIA) idRender(body.intradia, fresh);
    else xzRender(body.scalping, fresh);
    xz.key = key;
    msg.hidden = true;
  } catch (err) {
    logWeb('indicador', err);
    if (seq !== xz.seq) return;
    if (fresh || err.message === 'no_deposit') {
      msg.hidden = false;
      msg.textContent = err.message === 'no_deposit' ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} para desbloquear el gráfico.` : 'No hemos podido cargar el gráfico. Lo volvemos a intentar en unos segundos.';
    }
  }
  if (xz.active && !document.hidden) xz.timer = setTimeout(xzLoad, XZ_REFRESH[xzTf]);
}

function initTradingView() {
  const chart = document.querySelector('[data-tv-chart]');
  if (!chart || !session.get()) return;
  const state = { mode: 'xz', coin: 'BTC', interval: IS_INTRADIA ? '60' : '1', xzTf: XZ_TFS[0] };
  try {
    const saved = JSON.parse(localStorage.getItem(TV_KEY) || '{}');
    if (TV_COINS.includes(saved.coin)) state.coin = saved.coin;
    if (TV_INTERVALS.includes(saved.interval)) state.interval = saved.interval;
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  // Más monedas en un desplegable; si la guardada no está entre las rápidas, su botón.
  initCoinMore(document.querySelector('[data-tv-coins]'), 'data-tv-coin');
  if (!XZ_QUICK.includes(state.coin)) coinChip(document.querySelector('[data-tv-coins]'), 'data-tv-coin', state.coin);
  xz.state = state;
  const frameBox = document.querySelector('[data-tv-frame]');
  const xzBox = document.querySelector('[data-xz-chart]');
  const msg = document.querySelector('[data-xz-msg]');

  // Un iframe nuevo en cada cambio: el widget solo lee la configuración al cargar
  // (cambiar solo el «#…» de la dirección no lo recarga).
  const loadTv = () => {
    const frame = document.createElement('iframe');
    frame.title = 'Gráfico de TradingView';
    frame.allow = 'fullscreen; clipboard-write';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = tvUrl(state);
    frameBox.replaceChildren(frame);
  };

  const apply = ({ reloadTv = false } = {}) => {
    const isXz = state.mode === 'xz';
    const interval = isXz ? state.xzTf : state.interval;
    document.querySelectorAll('[data-tv-mode]').forEach((b) => b.classList.toggle('is-on', b.dataset.tvMode === state.mode));
    document.querySelectorAll('[data-tv-coin]').forEach((b) => b.classList.toggle('is-on', b.dataset.tvCoin === state.coin));
    document.querySelectorAll('[data-tv-interval]').forEach((b) => {
      b.classList.toggle('is-on', b.dataset.tvInterval === interval);
      b.hidden = isXz && 'tvOnly' in b.dataset;
    });
    document.querySelectorAll('[data-xz-info], [data-xz-legend], [data-xz-draw]').forEach((n) => (n.hidden = !isXz));
    xzBox.hidden = !isXz;
    frameBox.hidden = isXz;
    try {
      localStorage.setItem(TV_KEY, JSON.stringify({ coin: state.coin, interval: state.interval }));
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    if (isXz) {
      if (!xz.chart && !xzCreate(xzBox)) {
        msg.hidden = false;
        msg.textContent = 'No hemos podido cargar el gráfico. Recarga la página.';
        return;
      }
      xz.active = true;
      xzLoad();
    } else {
      xz.active = false;
      clearTimeout(xz.timer);
      msg.hidden = true;
      if (reloadTv || !frameBox.firstChild) loadTv();
    }
  };

  document.querySelector('[data-tv-modes]').addEventListener('click', (event) => {
    const button = event.target.closest('[data-tv-mode]');
    if (!button || button.dataset.tvMode === state.mode) return;
    state.mode = button.dataset.tvMode;
    apply();
  });
  document.querySelector('[data-tv-coins]').addEventListener('click', (event) => {
    const button = event.target.closest('[data-tv-coin]');
    if (!button || button.dataset.tvCoin === state.coin) return;
    state.coin = button.dataset.tvCoin;
    apply({ reloadTv: true });
  });
  document.querySelector('[data-tv-intervals]').addEventListener('click', (event) => {
    const button = event.target.closest('[data-tv-interval]');
    if (!button) return;
    const value = button.dataset.tvInterval;
    if (state.mode === 'xz') {
      if (!XZ_TFS.includes(value) || value === state.xzTf) return;
      state.xzTf = value;
    } else {
      if (value === state.interval) return;
      state.interval = value;
    }
    apply({ reloadTv: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && xz.active) xzLoad();
  });
  apply();

  // Pantalla completa: la del navegador o, si no se puede (iPhone), por encima de todo.
  const box = document.querySelector('[data-tv]');
  const full = document.querySelector('[data-tv-full]');
  const refresh = () => {
    const on = document.fullscreenElement === box || box.classList.contains('is-full');
    full.querySelector('span').textContent = on ? 'Salir' : 'Pantalla completa';
    full.setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('hm-lock', box.classList.contains('is-full'));
  };
  full.addEventListener('click', async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (box.classList.contains('is-full')) {
      box.classList.remove('is-full');
      return refresh();
    }
    if (document.fullscreenEnabled && box.requestFullscreen) {
      try {
        await box.requestFullscreen();
        return;
      } catch { /* sin log: el navegador no deja pantalla completa: se usa la de la web */ }
    }
    box.classList.add('is-full');
    refresh();
  });
  document.addEventListener('fullscreenchange', refresh);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && box.classList.contains('is-full')) full.click();
  });
}

/* Pantalla completa de un bloque con gráfico ([data-fs] con su botón
   [data-fs-btn]): la del navegador o, si no se puede (iPhone), por encima de
   todo. Ciclo de Bitcoin, Volume Profile y Fibonacci. */
function initFullscreenBoxes() {
  document.querySelectorAll('[data-fs]').forEach((box) => {
    const btn = box.querySelector('[data-fs-btn]');
    if (!btn) return;
    const refresh = () => {
      const on = document.fullscreenElement === box || box.classList.contains('is-full');
      btn.querySelector('span').textContent = on ? 'Salir' : 'Pantalla completa';
      btn.setAttribute('aria-pressed', String(on));
      document.body.classList.toggle('hm-lock', box.classList.contains('is-full'));
    };
    btn.addEventListener('click', async () => {
      if (document.fullscreenElement) return document.exitFullscreen();
      if (box.classList.contains('is-full')) {
        box.classList.remove('is-full');
        return refresh();
      }
      if (document.fullscreenEnabled && box.requestFullscreen) {
        try {
          await box.requestFullscreen();
          return;
        } catch { /* sin log: el navegador no deja pantalla completa: se usa la de la web */ }
      }
      box.classList.add('is-full');
      refresh();
    });
    document.addEventListener('fullscreenchange', refresh);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && box.classList.contains('is-full')) btn.click();
    });
  });
}
initFullscreenBoxes();

applyLinks();
initTradeLinks();
initNav();
initReveal();
initVipCard();
initMemberNav();
const PAGE = document.body.dataset.page;
fillPayClock();
/* Calendario económico (/socios/calendario/): el widget de Investing.com en
   español, hora de Madrid, solo Estados Unidos e importancia alta (3 toros). Se crea desde
   aquí para que sin depósito no se cargue. En el móvil, menos columnas. */
const ECAL_COUNTRIES = [5]; // Solo Estados Unidos
function calendarUrl(narrow) {
  const columns = narrow ? ['exc_currency', 'exc_importance', 'exc_actual', 'exc_forecast'] : ['exc_flags', 'exc_currency', 'exc_importance', 'exc_actual', 'exc_forecast', 'exc_previous'];
  const params = new URLSearchParams({
    columns: columns.join(','),
    importance: '3',
    features: 'datepicker,timezone,timeselector',
    countries: ECAL_COUNTRIES.join(','),
    calType: 'week',
    timeZone: '58', // (GMT +1:00) Madrid
    lang: '4', // español
  });
  return `https://sslecal2.investing.com/?${params.toString().replace(/%2C/g, ',')}`;
}

// A veces el widget de Investing no carga (su protección contra robots lo
// bloquea: bloqueadores de anuncios, VPN, algunas redes móviles…). Por eso:
// si no termina de cargar en ECAL_TIMEOUT_MS, se reintenta (ECAL_TRIES veces en
// total); si sigue sin cargar, se pasa solo a la «Lista rápida» (nuestro
// servidor: src/calendario.js) y queda en el registro. «↻ Recargar» lo vuelve
// a intentar cuando quiera el socio. Investing no deja ver si su página salió
// bien (es de otro sitio): si Investing la bloquea (enseña un error o su
// comprobación anti-robots) la web no lo puede saber, así que la lista está
// siempre a un toque y, si el socio la elige, se queda elegida (ECAL_VIEW_KEY).
const ECAL_TIMEOUT_MS = 15_000;
const ECAL_VIEW_KEY = 'xz_cal_vista';
const ECAL_TRIES = 3;

function ecalDay(t) {
  const s = new Date(t).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const ecalHour = (t) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

// La lista: un bloque por día (hora de Madrid), los ya pasados en gris y el
// siguiente marcado «Próxima».
function renderCalendarList(box, cal, now = Date.now()) {
  const items = cal.items || [];
  if (!items.length) return box.replaceChildren(el('p', 'ecal__loading', 'Esta semana no hay noticias de importancia alta de EE. UU.'));
  const next = items.find((e) => e.t > now);
  const days = new Map();
  for (const e of items) {
    const d = ecalDay(e.t);
    if (!days.has(d)) days.set(d, []);
    days.get(d).push(e);
  }
  const out = [];
  for (const [day, list] of days) {
    const sec = el('section', 'ecal-day');
    sec.append(el('h3', 'ecal-day__title', day));
    const ul = el('ul', 'ecal-day__list');
    for (const e of list) {
      const li = el('li', `ecal-ev${e.t <= now ? ' is-past' : ''}${e === next ? ' is-next' : ''}`);
      li.append(el('span', 'ecal-ev__time', ecalHour(e.t)));
      const body = el('div', 'ecal-ev__body');
      const title = el('p', 'ecal-ev__title', e.titulo);
      if (e.en) title.title = e.en;
      body.append(title);
      const meta = el('p', 'ecal-ev__meta');
      if (e === next) meta.append(el('span', 'ecal-ev__next', 'Próxima'));
      meta.append(el('span', '', `Previsión: ${e.prevision || '—'}`), el('span', '', `Anterior: ${e.anterior || '—'}`));
      body.append(meta);
      li.append(body);
      ul.append(li);
    }
    sec.append(ul);
    out.push(sec);
  }
  if (cal.vieja) out.push(el('p', 'ecal__help', `Lista de las ${ecalHour(cal.actualizado)}: ahora no se ha podido actualizar.`));
  box.replaceChildren(...out);
}

function initCalendar() {
  const box = document.querySelector('[data-ecal]');
  if (!box) return;
  const listBox = document.querySelector('[data-ecal-list]');
  const note = document.querySelector('[data-ecal-note]');
  const help = document.querySelector('[data-ecal-help]');
  const tabs = [...document.querySelectorAll('[data-ecal-tab]')];
  const narrow = window.matchMedia('(max-width: 640px)').matches;
  let tries = 0;
  let timer = null;
  let listLoaded = false;
  let listBusy = false;
  let gaveUp = false; // Investing no cargó tras ECAL_TRIES intentos
  let started = false; // ya se pidió Investing alguna vez

  const say = (text) => {
    if (!note) return;
    note.textContent = text || '';
    note.hidden = !text;
  };

  // remember: lo eligió el socio (no la vuelta automática a la lista).
  const show = (which, remember = false) => {
    if (remember) {
      try {
        localStorage.setItem(ECAL_VIEW_KEY, which);
      } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    }
    for (const t of tabs) {
      const on = t.dataset.ecalTab === which;
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-pressed', String(on));
    }
    box.hidden = which !== 'investing';
    if (listBox) listBox.hidden = which !== 'lista';
    if (help) help.hidden = which !== 'investing';
    if (which === 'lista') loadList();
    // Volver a «Investing» después de rendirse: otra tanda de intentos.
    if (which === 'investing' && (gaveUp || !started)) restart();
  };

  async function loadList(force = false) {
    if (!listBox || listBusy || (listLoaded && !force)) return;
    listBusy = true;
    try {
      const body = await apiJson(API.calendario, force ? 0 : 10 * 60_000);
      if (body.code === 'no_session') return logout(true);
      if (!body.ok) throw new Error(body.code);
      renderCalendarList(listBox, body.calendario);
      listLoaded = true;
    } catch (err) {
      logWeb('calendario lista', err);
      listBox.replaceChildren(el('p', 'ecal__loading', 'No hemos podido cargar la lista. Inténtalo en unos minutos.'));
    } finally {
      listBusy = false;
    }
  }

  const failed = () => {
    clearTimeout(timer);
    if (tries < ECAL_TRIES) return load();
    gaveUp = true;
    logWeb('calendario', new Error(`Investing no carga tras ${ECAL_TRIES} intentos`));
    say('El calendario de Investing no ha cargado. Te enseñamos la lista rápida; pulsa «↻ Recargar» para intentarlo otra vez.');
    show('lista');
  };

  function load() {
    tries += 1;
    clearTimeout(timer);
    const frame = document.createElement('iframe');
    frame.className = 'ecal__frame';
    frame.title = 'Calendario económico de Investing.com';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    // Cada intento, una dirección nueva (así no sale una copia rota guardada).
    frame.src = tries > 1 ? `${calendarUrl(narrow)}&_=${Date.now()}` : calendarUrl(narrow);
    frame.addEventListener('load', () => clearTimeout(timer), { once: true });
    frame.addEventListener('error', failed, { once: true });
    timer = setTimeout(failed, ECAL_TIMEOUT_MS);
    box.replaceChildren(frame);
  }

  function restart() {
    started = true;
    say('');
    tries = 0;
    gaveUp = false;
    box.replaceChildren(el('p', 'ecal__loading', 'Cargando calendario…'));
    load();
  }

  for (const t of tabs) t.addEventListener('click', () => show(t.dataset.ecalTab, true));
  // «↻ Recargar»: lo que se esté viendo (Investing o la lista).
  document.querySelector('[data-ecal-retry]')?.addEventListener('click', () => {
    if (listBox && !listBox.hidden) {
      say('');
      loadList(true);
    } else restart();
  });
  let saved = null;
  try {
    saved = localStorage.getItem(ECAL_VIEW_KEY);
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  // Si el socio eligió la lista, sale la lista (e Investing no se pide hasta que lo toque).
  show(listBox && saved === 'lista' ? 'lista' : 'investing');
}

/* Noticias (/socios/noticias/): titulares de Watcher Guru (src/noticias.js),
   con la fuente y el efecto en cada mercado. Se recargan solas cada minuto;
   las nuevas salen marcadas un momento. */
const NEWS_MARKETS = { crypto: 'Cripto', stocks: 'Bolsa', bonds: 'Bonos', forex: 'Divisas', commodities: 'Materias primas' };
const NEWS_DIRS = { bullish: ['alcista', 'up', '▲'], bearish: ['bajista', 'down', '▼'], neutral: ['neutral', 'flat', '•'] };
const NEWS_REFRESH_MS = 60_000;

function newsAgo(time, now = Date.now()) {
  const min = Math.max(0, Math.round((now - time) / 60_000));
  if (min < 1) return 'ahora';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
}

function newsRow(item, fresh) {
  const li = el('li', `news__item${fresh ? ' is-new' : ''}`);
  const time = el('time', 'news__time', newsAgo(item.time));
  time.dateTime = new Date(item.time).toISOString();
  time.title = new Date(item.time).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
  time.dataset.newsTime = String(item.time);
  const body = el('div', 'news__body');
  const linked = item.url && isSafeUrl(item.url);
  const head = linked ? el('a', 'news__title', item.headline) : el('p', 'news__title', item.headline);
  if (linked) {
    head.href = item.url;
    head.target = '_blank';
    head.rel = 'noopener nofollow';
  }
  if (item.en) {
    head.title = `Original: ${item.en}`;
    head.lang = 'es';
  }
  const meta = el('div', 'news__meta');
  meta.append(el('span', 'news__source', item.more ? `${item.source} +${item.more}` : item.source));
  for (const m of item.markets.filter((x) => x.direction !== 'neutral' || x.impact === 'high').slice(0, 3)) {
    const [word, cls, arrow] = NEWS_DIRS[m.direction] || NEWS_DIRS.neutral;
    const chip = el('span', `news__chip news__chip--${cls}${m.impact === 'high' ? ' is-high' : ''}`, `${arrow} ${NEWS_MARKETS[m.market] || m.market} ${word}`);
    if (m.impact === 'high') chip.title = 'Impacto alto';
    meta.append(chip);
  }
  for (const t of item.tickers) meta.append(el('span', `news__ticker news__ticker--${(NEWS_DIRS[t.direction] || NEWS_DIRS.neutral)[1]}`, t.symbol));
  body.append(head, meta);
  li.append(time, body);
  return li;
}

function initNews() {
  const list = document.querySelector('[data-news-list]');
  if (!list || !session.get()) return;
  const empty = document.querySelector('[data-news-empty]');
  const status = document.querySelector('[data-news-status]');
  const dot = document.querySelector('[data-news-dot]');
  let feed = 'cripto';
  let seen = null; // ids ya pintados en este feed (para marcar las nuevas)
  let timer = null;
  let busy = false;

  const setStatus = (text, state) => {
    status.textContent = text;
    dot.dataset.state = state;
  };

  const load = async () => {
    if (busy) return;
    busy = true;
    const asked = feed;
    try {
      const body = await apiJson(`${API.noticias}?feed=${encodeURIComponent(asked)}`, seen ? 0 : 2 * 60_000);
      if (body.code === 'no_session') return logout(true);
      if (!body.ok) throw new Error(body.code);
      if (asked !== feed) return;
      const items = body.noticias.items;
      const fresh = seen ? new Set(items.filter((n) => !seen.has(n.id)).map((n) => n.id)) : new Set();
      seen = new Set(items.map((n) => n.id));
      list.replaceChildren(...items.map((n) => newsRow(n, fresh.has(n.id))));
      empty.hidden = items.length > 0;
      empty.textContent = 'No hay noticias ahora mismo.';
      setStatus(`Actualizado ${new Date(body.noticias.updated).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`, 'on');
    } catch (err) {
      logWeb('noticias', err);
      if (!list.children.length) {
        empty.hidden = false;
        empty.textContent = err.message === 'no_deposit' ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} para desbloquear las noticias.` : 'No hemos podido cargar las noticias. Inténtalo en unos minutos.';
      }
      setStatus('Sin conexión, reintentando…', 'wait');
    } finally {
      busy = false;
    }
  };

  const schedule = () => {
    clearInterval(timer);
    timer = setInterval(() => {
      if (document.hidden) return;
      load();
    }, NEWS_REFRESH_MS);
  };

  document.querySelectorAll('[data-news-feed]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (btn.dataset.newsFeed === feed) return;
      feed = btn.dataset.newsFeed;
      seen = null;
      document.querySelectorAll('[data-news-feed]').forEach((b) => b.classList.toggle('is-on', b === btn));
      list.replaceChildren();
      empty.hidden = false;
      empty.textContent = 'Cargando noticias…';
      busy = false;
      load();
      schedule();
    })
  );
  // «hace X min» al día sin pedir nada; al volver a la pestaña, recarga.
  setInterval(() => list.querySelectorAll('[data-news-time]').forEach((t) => (t.textContent = newsAgo(Number(t.dataset.newsTime)))), 30_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) load();
  });
  load();
  schedule();
}

/* Estrategia + Indicador Japonés (/socios/estrategia/): el vídeo de YouTube
   sale del atributo data-strat-video de la página (el ID del vídeo). Vacío,
   se queda el aviso de «Vídeo en preparación». */
// Página /baja/ (enlace de los emails automáticos: #u=<cuenta>&t=<firma>):
// dejar de recibirlos o volver a recibirlos.
function initBaja() {
  const q = new URLSearchParams(location.hash.slice(1));
  const u = q.get('u');
  const t = q.get('t');
  const msg = document.querySelector('[data-baja-msg]');
  const off = document.querySelector('[data-baja-off]');
  const on = document.querySelector('[data-baja-on]');
  if (!u || !t) {
    msg.textContent = 'Este enlace no es válido. Usa el enlace del último email que te enviamos o escríbenos a Soporte.';
    off.hidden = true;
    return;
  }
  const send = async (alta) => {
    off.disabled = on.disabled = true;
    try {
      const res = await fetch(API.baja, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u, t, alta }) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.code);
      msg.textContent = body.optout ? 'Listo: ya no te enviaremos más emails automáticos. Si cambias de idea, puedes volver a recibirlos aquí.' : 'Listo: volverás a recibir nuestros emails.';
      off.hidden = body.optout;
      on.hidden = !body.optout;
    } catch (err) {
      logWeb('baja de correos', err);
      msg.textContent = err.message === 'invalid_link' ? 'Este enlace no es válido. Escríbenos a Soporte y te damos de baja.' : 'No hemos podido guardarlo. Inténtalo de nuevo en unos minutos.';
    } finally {
      off.disabled = on.disabled = false;
    }
  };
  off.addEventListener('click', () => send(false));
  on.addEventListener('click', () => send(true));
}

// ---------- App web (manifest.webmanifest)
// En Android (Chrome, Edge, Samsung): «Instalar app» con un toque (el aviso
// beforeinstallprompt del navegador). En iPhone y iPad no hay botón posible:
// se enseña cómo hacerlo (Compartir → «Añadir a pantalla de inicio»). A quien
// ya la abre como app no se le enseña nada.
function svgPath(d, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

async function startInstall() {
  if (installEvent) {
    const event = installEvent;
    installEvent = null;
    event.prompt();
    try {
      await event.userChoice;
    } catch { /* sin log: la persona cerró el aviso de instalar */ }
    refreshInstall();
    return;
  }
  if (IS_IOS) iosInstallGuide();
}

// iPhone y iPad: los dos pasos, en una hoja que sube desde abajo.
function iosInstallGuide() {
  document.querySelector('.appguide')?.remove();
  const sheet = el('div', 'appguide');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Instalar la app de XZ TRADERS');
  const box = el('div', 'appguide__box');
  const close = el('button', 'appguide__close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Cerrar');
  close.append(icon('i-close'));
  const appIcon = el('img', 'appguide__icon');
  appIcon.src = '/assets/img/app-192.png';
  appIcon.alt = '';
  const step = (n, text, d) => {
    const li = el('li', 'appguide__step');
    li.append(el('span', 'appguide__n', String(n)), el('span', '', text), svgPath(d, 'appguide__glyph'));
    return li;
  };
  const steps = el('ol', 'appguide__steps');
  steps.append(
    step(1, 'Pulsa el botón Compartir de Safari (abajo o arriba, junto a la dirección).', SHARE_D),
    step(2, 'Baja y elige «Añadir a pantalla de inicio». Luego, «Añadir».', ADD_D),
  );
  box.append(close, appIcon, el('h2', 'appguide__title', 'Instala XZ TRADERS en tu iPhone'), el('p', 'appguide__text', 'Te quedará el icono en la pantalla de inicio y se abrirá a pantalla completa, como una app. La primera vez, entra con tu email y contraseña.'), steps);
  sheet.append(box);
  const shut = () => sheet.remove();
  close.addEventListener('click', shut);
  sheet.addEventListener('click', (event) => event.target === sheet && shut());
  document.addEventListener('keydown', function onKey(event) {
    if (event.key !== 'Escape') return;
    shut();
    document.removeEventListener('keydown', onKey);
  });
  document.body.append(sheet);
  close.focus();
}

// Casilla «Instalar app» del menú «Más» (oculta si no se puede).
function installTile() {
  const b = el('button', 'mmenu__tile mmenu__tile--app');
  b.type = 'button';
  b.dataset.installApp = '';
  b.hidden = !canInstall();
  b.append(svgPath(PHONE_D), el('span', '', 'Instalar app'));
  return b;
}

// Aviso en el Inicio (móvil y tableta), que se puede cerrar durante 30 días.
function installCard() {
  const wrap = el('section', 'container appwrap');
  wrap.dataset.installCard = '';
  const card = el('div', 'appcard');
  const img = el('img', 'appcard__icon');
  img.src = '/assets/img/app-192.png';
  img.alt = '';
  const text = el('div', 'appcard__text');
  text.append(el('strong', '', 'XZ TRADERS en tu móvil'), el('span', '', 'Instala la app y opera a un toque.'));
  const go = el('button', 'btn appcard__go');
  go.type = 'button';
  go.dataset.installApp = '';
  go.textContent = 'Instalar';
  const x = el('button', 'appcard__close');
  x.type = 'button';
  x.setAttribute('aria-label', 'Ahora no');
  x.append(icon('i-close'));
  x.addEventListener('click', () => {
    try {
      localStorage.setItem(INSTALL_HIDE_KEY, String(Date.now()));
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    wrap.remove();
  });
  card.append(img, text, go, x);
  wrap.append(card);
  return wrap;
}

function installCardHidden() {
  try {
    return Date.now() - Number(localStorage.getItem(INSTALL_HIDE_KEY) || 0) < 30 * 86_400_000;
  } catch { // sin log: almacenamiento del navegador (privado o lleno)
    return false;
  }
}

function refreshInstall() {
  const ok = canInstall();
  document.querySelectorAll('.mmenu__tile--app').forEach((b) => (b.hidden = !ok));
  const card = document.querySelector('[data-install-card]');
  if (!ok) card?.remove();
  // Un solo aviso a la vez: si hay un paso pendiente en la página, ese manda.
  else if (!card && PAGE === 'panel' && !installCardHidden() && !document.querySelector('.stepban') && window.matchMedia('(max-width: 1024px)').matches) {
    // Debajo del cashback, que va lo primero.
    const top = document.querySelector('[data-dash-content] [data-hcb]') || document.querySelector('[data-dash-content] .page-head');
    top?.after(installCard());
  }
}

function initInstall() {
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-install-app]')) startInstall();
  });
  if (IS_APP) document.documentElement.classList.add('is-app');
  refreshInstall();
}

// Secciones que entran al hacer scroll: solo las que están por debajo de la
// pantalla al cargar (las de arriba ya tienen su animación de entrada).
function initScrollIn() {
  if (REDUCE_MOTION || !('IntersectionObserver' in window) || !MEMBER_PAGES.includes(PAGE)) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -6% 0px' }
  );
  const mark = () => {
    const h = window.innerHeight;
    document.querySelectorAll('main .dash-sec:not(.xz-reveal), main .pcard:not(.xz-reveal)').forEach((n) => {
      if (n.closest('.xz-reveal')) return;
      const r = n.getBoundingClientRect();
      if (!r.height || r.top < h) return;
      n.classList.add('xz-reveal');
      io.observe(n);
    });
  };
  mark();
  setTimeout(mark, 700);
  window.addEventListener('load', () => setTimeout(mark, 100), { once: true });
}

// «Cargando…»: el texto brilla mientras llegan los datos.
const LOADING_SEL = '.ac-msg, .cy-msg, .ecal__loading, .hm__msg, .liq-empty, .news__empty, .vp-msg, .rk-empty, [data-news-status], [data-tp-loading-text], .dash-state p';
function initLoadingShine() {
  const root = document.querySelector('main');
  if (!root || REDUCE_MOTION) return;
  let queued = false;
  const update = () => {
    queued = false;
    root.querySelectorAll(LOADING_SEL).forEach((n) => n.classList.toggle('is-loading', /^Cargando/.test(n.textContent.trim())));
  };
  update();
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }).observe(root, { subtree: true, childList: true, characterData: true });
}

// Visitas para el informe diario (src/estadisticas.js): solo la página y si
// llega de fuera de la web. Sin cookies ni nada guardado en el navegador. Las
// páginas preparadas por detrás (precarga) cuentan solo si se abren.
function initVisit() {
  if (!PAGE || navigator.webdriver || !navigator.sendBeacon) return;
  const send = () => {
    let entry = true;
    try {
      entry = !document.referrer || new URL(document.referrer).host !== location.host;
    } catch { /* sin log: referrer ilegible: no es un fallo */ }
    try {
      navigator.sendBeacon(API.visita, JSON.stringify({ p: location.pathname, e: entry }));
    } catch { /* sin log: es el propio contador de visitas */ }
  };
  if (document.prerendering) document.addEventListener('prerenderingchange', send, { once: true });
  else send();
}

// Animación de entrada de las páginas de socio (styles.css, .xz-enter): las
// secciones suben un poco al aparecer, una detrás de otra. Si la página se ha
// preparado por detrás (precarga), espera a que se muestre para animarla.
function initEnter() {
  if (!MEMBER_PAGES.includes(PAGE) || REDUCE_MOTION) return;
  const go = () => document.documentElement.classList.add('xz-enter');
  if (document.prerendering) document.addEventListener('prerenderingchange', go, { once: true });
  else go();
}

// Navegación instantánea: con la sesión abierta, el navegador prepara por
// detrás la sección a la que vas (al pasar el ratón o tocar el enlace) y
// descarga ya las demás. Solo Chrome y Edge; el resto lo ignora. La CSP de las
// páginas de socio lleva la huella de PRERENDER_RULES para permitirlo.
// Tal cual: su huella (sha256) está en la CSP de las páginas de socio (test/api.test.js).
const PRERENDER_RULES = '{"prerender":[{"source":"document","where":{"and":[{"href_matches":"/socios/*"},{"not":{"href_matches":"/socios/admin/*"}},{"not":{"selector_matches":"[target=_blank]"}}]},"eagerness":"moderate"}],"prefetch":[{"source":"document","where":{"and":[{"href_matches":"/socios/*"},{"not":{"href_matches":"/socios/admin/*"}},{"not":{"selector_matches":"[target=_blank]"}}]},"eagerness":"eager"}]}';
function initPrerender() {
  if (!session.get() || !MEMBER_PAGES.includes(PAGE) || !HTMLScriptElement.supports?.('speculationrules')) return;
  const rules = el('script');
  rules.type = 'speculationrules';
  rules.textContent = PRERENDER_RULES;
  document.head.append(rules);
}

// Cuenta master (sesión con master: la del dueño): los enlaces de los
// indicadores escritos en la página (como «Añadir a TradingView») no se ven,
// para poder enseñar la pantalla.
function hideMasterLinks() {
  if (!session.get() || sessionData()?.master !== true) return;
  document.querySelectorAll('a[href*="tradingview.com/script"]').forEach((a) => {
    const tag = el('span', `${a.className} is-hidden-link`, 'Acceso activo');
    tag.setAttribute('aria-disabled', 'true');
    a.replaceWith(tag);
  });
}

function initStrategy() {
  const box = document.querySelector('[data-strat-video]');
  const id = box?.dataset.stratVideo?.trim();
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return;
  const frame = document.createElement('iframe');
  frame.className = 'strat__frame';
  frame.title = 'Scalping Japonés: tutorial de scalping japonés de XZ TRADERS';
  frame.allow = 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen';
  frame.allowFullscreen = true;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.src = `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1`;
  box.replaceChildren(frame);
  box.classList.add('has-video');
}

/* ==========================================================================
   Ciclo de Bitcoin (/socios/ciclo/): el análisis llega hecho de
   /api/mercado/ciclo (src/ciclo.js). Aquí se pinta: tarjetas del ciclo
   actual, el gráfico (escala logarítmica) con las fases de colores, halvings,
   techos, suelos y la proyección, y las tablas.
   ========================================================================== */
const CY_DAY = 86_400;
const CY_COLORS = {
  alcista: [34, 201, 138],
  bajista: [240, 82, 82],
  lateral: [245, 197, 66],
  suelo: [240, 82, 82],
  techo: [34, 201, 138],
};
const CY_NAMES = { alcista: 'Alcista', bajista: 'Bajista', lateral: 'Lateral' };
const cyRgba = (tipo, a) => `rgba(${CY_COLORS[tipo].join(', ')}, ${a})`;
const cyUsd = (n) => `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: n < 1000 ? 2 : 0, useGrouping: 'always' }).format(n)} $`;
const cyDate = (t) => new Date(t * 1000).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const cyMonth = (t) => new Date(t * 1000).toLocaleDateString('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const cyPct = (n) => `${n > 0 ? '+' : ''}${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(n)} %`;
const cyDays = (n) => `${formatNumber(n)} días`;

class CyclePrimitive {
  constructor() {
    this.d = null;
    this.views = [
      { zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this.drawBack(target) }) },
      { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.drawTop(target) }) },
    ];
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart;
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.chart = null;
  }

  paneViews() {
    return this.views;
  }

  set(d) {
    this.d = d;
    this.requestUpdate?.();
  }

  x(t) {
    return this.chart.timeScale().logicalToCoordinate((t - this.d.t0) / CY_DAY);
  }

  y(price) {
    return this.series.priceToCoordinate(price);
  }

  band(ctx, h, from, to, fill, { dashed = false, label = '', sub = '', color = '', y0 = 16, always = false } = {}) {
    const a = this.x(from);
    const b = this.x(to);
    if (a === null || b === null || b - a < 0.5) return;
    ctx.fillStyle = fill;
    ctx.fillRect(a, 0, b - a, h);
    if (dashed) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      for (const x of [a, b]) {
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, 0);
        ctx.lineTo(Math.round(x) + 0.5, h);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save();
    ctx.font = '600 11px Geist, system-ui, sans-serif';
    const fits = ctx.measureText(label).width + 8 <= b - a;
    ctx.restore();
    if (label && (always || fits)) {
      ctx.save();
      ctx.font = '600 11px Geist, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = color || 'rgba(255,255,255,0.7)';
      let mid = (a + b) / 2;
      const narrow = (this.W || 1000) < 600;
      if (always) {
        // Ventanas estrechas: la etiqueta con fondo, aunque se salga de la banda (pero no del gráfico).
        const w = Math.max(ctx.measureText(label).width, sub && !narrow ? ctx.measureText(sub).width : 0) + 12;
        mid = Math.max(w / 2 + 2, Math.min((this.W || Infinity) - w / 2 - 2, mid));
        ctx.fillStyle = 'rgba(10, 10, 15, 0.85)';
        ctx.fillRect(mid - w / 2, y0 - 13, w, sub && !narrow ? 32 : 18);
        ctx.fillStyle = color;
      }
      ctx.fillText(label, mid, y0);
      if (sub && (always ? !narrow : b - a > 60)) {
        ctx.font = '500 10.5px Geist, system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fillText(sub, mid, y0 + 14);
      }
      ctx.restore();
    }
  }

  drawBack(target) {
    if (!this.d) return;
    const { fases, proy } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const h = mediaSize.height;
      this.W = mediaSize.width;
      for (const f of fases) {
        const dias = Math.round((f.hasta - f.desde) / CY_DAY);
        this.band(ctx, h, f.desde, f.hasta, cyRgba(f.tipo, 0.1), { label: CY_NAMES[f.tipo], sub: `${formatNumber(dias)} d${f.enCurso ? '…' : ''}`, color: cyRgba(f.tipo, 0.95) });
      }
      for (const s of proy) {
        if (s.tipo === 'suelo' || s.tipo === 'techo') {
          this.band(ctx, h, s.desde, s.hasta, cyRgba(s.tipo, 0.16), { dashed: true, color: cyRgba(s.tipo, 0.95), label: s.tipo === 'suelo' ? 'Suelo estimado' : 'Techo estimado', sub: `${cyMonth(s.desde)} – ${cyMonth(s.hasta)}`, y0: s.tipo === 'suelo' ? 58 : 92, always: true });
        } else {
          this.band(ctx, h, s.desde, s.hasta, cyRgba(s.tipo, 0.05), { label: `${CY_NAMES[s.tipo]} (proy.)`, color: cyRgba(s.tipo, 0.7) });
        }
      }
    });
  }

  drawTop(target) {
    if (!this.d) return;
    const { halvings, next, techos, suelos, hoy } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const h = mediaSize.height;
      const vline = (t, color, dash, label) => {
        const x = this.x(t);
        if (x === null) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, 40);
        ctx.lineTo(Math.round(x) + 0.5, h);
        ctx.stroke();
        ctx.restore();
        if (label) {
          ctx.save();
          ctx.font = '600 10.5px Geist, system-ui, sans-serif';
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          ctx.fillText(label, x, h - 8);
          ctx.restore();
        }
      };
      for (const hv of halvings) vline(hv.t, 'rgba(195, 193, 255, 0.75)', [3, 3], `Halving ${new Date(hv.t * 1000).getUTCFullYear()}`);
      vline(next.t, 'rgba(195, 193, 255, 0.9)', [6, 4], `Halving ${new Date(next.t * 1000).getUTCFullYear()} (est.)`);
      vline(hoy, 'rgba(255, 255, 255, 0.55)', [2, 3], 'Hoy');
      // Años en la parte proyectada (el eje de abajo solo llega hasta hoy).
      ctx.save();
      ctx.font = '600 11px Geist, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.textAlign = 'center';
      for (let y = new Date(hoy * 1000).getUTCFullYear() + 1; y <= new Date(this.d.end * 1000).getUTCFullYear(); y++) {
        const x = this.x(Date.UTC(y, 0, 1) / 1000);
        if (x !== null) ctx.fillText(String(y), x, h - 26);
      }
      ctx.restore();

      const dot = (t, price, color, up, label) => {
        const x = this.x(t);
        const y = this.y(price);
        if (x === null || y === null) return;
        ctx.save();
        ctx.fillStyle = color;
        ctx.strokeStyle = '#0a0a0f';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '600 11px Geist, system-ui, sans-serif';
        ctx.textAlign = 'center';
        const ty = up ? y - 10 : y + 18;
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = 'rgba(10, 10, 15, 0.8)';
        ctx.fillRect(x - w / 2, ty - 12, w, 16);
        ctx.fillStyle = color;
        ctx.fillText(label, x, ty);
        ctx.restore();
      };
      for (const t of techos) dot(t.t, t.precio, t.confirmado ? '#22c98a' : 'rgba(34,201,138,0.6)', true, cyUsd(t.precio));
      for (const s of suelos) dot(s.t, s.precio, s.confirmado ? '#f05252' : 'rgba(240,82,82,0.75)', false, s.confirmado ? cyUsd(s.precio) : `${cyUsd(s.precio)} (mín.)`);
    });
  }
}

function cyCard(kicker, value, sub, extra = '') {
  const card = el('article', `cy-card${extra ? ` ${extra}` : ''}`);
  card.append(el('p', 'cy-card__k', kicker));
  if (value instanceof Node) card.append(value);
  else card.append(el('strong', 'cy-card__v', value));
  if (sub) card.append(el('small', 'cy-card__s', sub));
  return card;
}

function cyGauge(valor, label) {
  const box = el('div', 'cy-gauge');
  const bar = el('div', 'cy-gauge__bar');
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(100, valor))}%`;
  bar.append(fill);
  const head = el('div', 'cy-gauge__head');
  head.append(el('strong', 'cy-card__v', `${valor}`), el('span', 'cy-gauge__of', '/100'), el('span', 'cy-gauge__label', label));
  box.append(head, bar);
  return box;
}

function cyRenderCards(c) {
  const box = document.querySelector('[data-cy-cards]');
  const a = c.actual;
  const m = c.medias;
  const cards = [];
  // Fase actual
  const faseV = el('strong', `cy-card__v cy-fase cy-fase--${a.fase}`, CY_NAMES[a.fase]);
  const faseSub =
    a.fase === 'bajista'
      ? `Día ${formatNumber(a.diasEnFase)} desde el techo (${cyDate(a.techo.t)}). Los bajistas anteriores duraron ${m.bajista.min}–${m.bajista.max} días.`
      : a.fase === 'alcista'
        ? `Día ${formatNumber(a.diasEnFase)} desde el halving. Los alcistas anteriores duraron ${m.alcista.min}–${m.alcista.max} días.`
        : `Desde el suelo (${cyDate(a.faseDesde)}). Faltan ${formatNumber(c.proximoHalving.dias)} días para el halving.`;
  cards.push(cyCard('Fase actual', faseV, faseSub, 'cy-card--fase'));
  // Suelo
  const s = a.indicadorSuelo;
  if (s) {
    const label = s.marcado ? 'Suelo marcado' : s.valor >= 80 ? 'Zona de suelo' : s.valor >= 50 ? 'Acercándose' : 'Aún lejos';
    const sub = s.marcado
      ? `El suelo del ciclo ya está: ${cyUsd(c.ciclos.at(-1).suelo.precio)} (${cyDate(c.ciclos.at(-1).suelo.t)}).`
      : a.fase === 'bajista'
        ? `Por tiempo ${s.tiempo} y por caída ${s.precio}. Mínimo actual: ${cyUsd(c.proyeccion.suelo.minimoActual.precio)} (${cyDate(c.proyeccion.suelo.minimoActual.t)}).`
        : 'Se calcula cuando empiece el bajista.';
    cards.push(cyCard('Indicador de suelo', cyGauge(s.valor, label), sub, 'cy-card--suelo'));
  }
  // Próximo halving
  const nh = c.proximoHalving;
  cards.push(cyCard('Próximo halving', cyMonth(nh.t), `${cyDate(nh.t)} aprox. · faltan ${formatNumber(nh.dias)} días · bloque ${formatNumber(nh.bloque)}`));
  // Próximo techo
  const tp = c.proyeccion.techo;
  if (tp) cards.push(cyCard(a.fase === 'alcista' ? 'Techo estimado' : 'Próximo techo estimado', cyMonth(tp.media), `Entre ${cyMonth(tp.desde)} y ${cyMonth(tp.hasta)}, si dura como los alcistas anteriores. Indicador de techo: ${a.indicadorTecho?.valor ?? 0}/100.`));
  box.replaceChildren(...cards);
}

function cyRenderPhases(c) {
  const box = document.querySelector('[data-cy-phases]');
  const rows = [
    ['alcista', 'Alcista', 'Del halving al techo', (x) => x.dias.alcista, (x) => x.techo.confirmado],
    ['bajista', 'Bajista', 'Del techo al suelo', (x) => x.dias.bajista, (x) => x.suelo?.confirmado],
    ['lateral', 'Lateral', 'Del suelo al siguiente halving', (x) => x.dias.lateral, (x) => x.cerrado],
  ];
  box.replaceChildren(
    ...rows.map(([tipo, name, what, get, ok]) => {
      const st = c.medias[tipo];
      const row = el('div', `cy-phase cy-phase--${tipo}`);
      const head = el('div', 'cy-phase__head');
      head.append(el('strong', '', name), el('span', '', what));
      const nums = el('div', 'cy-phase__nums');
      nums.append(el('b', '', st ? `${formatNumber(st.media)} días` : '—'), el('span', '', st ? `de media · ${st.min}–${st.max}` : ''));
      const chips = el('div', 'cy-phase__chips');
      for (const x of c.ciclos) {
        const v = get(x);
        if (v == null) continue;
        chips.append(el('span', ok(x) ? '' : 'is-live', `${new Date(x.halving.t * 1000).getUTCFullYear()}: ${formatNumber(v)}${ok(x) ? '' : '…'}`));
      }
      row.append(head, nums, chips);
      return row;
    })
  );
}

function cyRenderScenarios(c) {
  const box = document.querySelector('[data-cy-scen]');
  const title = document.querySelector('[data-cy-scen-title]');
  const a = c.actual;
  const rows = [];
  const row = (name, value, sub, cls = '') => {
    const r = el('div', `cy-scen__row${cls ? ` ${cls}` : ''}`);
    const left = el('div', '');
    left.append(el('strong', '', name), el('span', '', sub));
    r.append(left, el('b', '', value));
    return r;
  };
  if (a.fase === 'bajista' && c.proyeccion.suelo) {
    title.textContent = 'Escenarios de suelo';
    const ps = c.proyeccion.suelo;
    rows.push(row('Mínimo actual', cyUsd(ps.minimoActual.precio), `${cyDate(ps.minimoActual.t)} · ${cyPct(ps.minimoActual.caida)} desde el techo`, 'is-now'));
    for (const e of ps.escenarios) rows.push(row(e.id === 'tendencia' ? 'Si sigue la tendencia' : 'Si cae como la media', cyUsd(e.precio), `${cyPct(e.caida)} desde el techo · ${e.id === 'tendencia' ? 'cada ciclo cae menos' : 'media de los ciclos anteriores'}`));
    if (ps.ventana) rows.push(row('Ventana por tiempo', `${cyMonth(ps.ventana.desde)} – ${cyMonth(ps.ventana.hasta)}`, `${c.medias.bajista.min}–${c.medias.bajista.max} días tras el techo`));
  } else {
    title.textContent = 'Fechas clave';
    rows.push(row('Próximo halving', cyDate(c.proximoHalving.t), `bloque ${formatNumber(c.proximoHalving.bloque)}`));
    if (c.proyeccion.techo) rows.push(row('Ventana del techo', `${cyMonth(c.proyeccion.techo.desde)} – ${cyMonth(c.proyeccion.techo.hasta)}`, 'por lo que duraron los alcistas'));
  }
  rows.push(row('Precio de BTC', cyUsd(c.precio.precio), `${cyDate(c.precio.t)} · ${cyPct(a.caidaDesdeTecho)} desde el último techo`));
  box.replaceChildren(...rows);
}

function cyRenderTable(c) {
  const table = document.querySelector('[data-cy-table]');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of ['Ciclo', 'Halving', 'Techo', 'Suelo', 'Alcista', 'Bajista', 'Lateral', 'Subida']) hr.append(el('th', '', h));
  thead.append(hr);
  const tbody = el('tbody');
  for (const x of c.ciclos) {
    const tr = el('tr', x.cerrado ? '' : 'is-live');
    const cell = (main, sub, cls = '') => {
      const td = el('td', cls);
      td.append(el('strong', '', main));
      if (sub) td.append(el('small', '', sub));
      return td;
    };
    tr.append(
      cell(`${new Date(x.halving.t * 1000).getUTCFullYear()}`, x.cerrado ? '' : 'en curso'),
      cell(cyDate(x.halving.t), `bloque ${formatNumber(x.halving.bloque)}`),
      cell(cyUsd(x.techo.precio), cyDate(x.techo.t), 'is-up'),
      x.suelo ? cell(cyUsd(x.suelo.precio), `${cyDate(x.suelo.t)}${x.suelo.confirmado ? '' : ' · sin confirmar'}`, 'is-down') : cell('—', ''),
      cell(cyDays(x.dias.alcista), ''),
      x.dias.bajista != null ? cell(cyDays(x.dias.bajista), cyPct(x.caida), 'is-down') : cell('—', ''),
      x.dias.lateral != null ? cell(cyDays(x.dias.lateral), '') : cell('—', ''),
      cell(`×${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(x.subida)}`, 'desde el suelo anterior', 'is-up')
    );
    tbody.append(tr);
  }
  table.replaceChildren(thead, tbody);
}

function cyRenderChart(c) {
  const L = window.LightweightCharts;
  const box = document.querySelector('[data-cy-chart]');
  if (!L || !box) return;
  const grid = 'rgba(255, 255, 255, 0.04)';
  const chart = L.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#0a0a0f' }, textColor: '#a4a4b0', fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)', mode: L.PriceScaleMode.Logarithmic, scaleMargins: { top: 0.12, bottom: 0.1 } },
    // Sin el mínimo de separación entre velas: así cabe todo, de 2011 a la proyección.
    timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', rightOffset: 0, minBarSpacing: 0.01 },
    crosshair: { mode: L.CrosshairMode.Normal },
    localization: { locale: 'es-ES', priceFormatter: (p) => cyUsd(p), timeFormatter: (t) => cyDate(t) },
  });
  const series = chart.addSeries(L.LineSeries, { color: '#ececf2', lineWidth: 2, priceLineVisible: false, lastValueVisible: true });
  // Un punto por día hasta hoy; la proyección se pinta a la derecha, en el
  // espacio libre del eje (índice lógico = días desde el primer día).
  const t0 = c.serie[0][0];
  const end = Math.max(...c.proyeccion.segmentos.map((s) => s.hasta), c.proximoHalving.t) + 120 * CY_DAY;
  series.setData(c.serie.map(([time, value]) => ({ time, value })));
  const lastIndex = (end - t0) / CY_DAY;
  const prim = new CyclePrimitive();
  series.attachPrimitive(prim);
  prim.set({
    t0,
    fases: c.fases,
    proy: c.proyeccion.segmentos,
    halvings: c.halvings,
    next: c.proximoHalving,
    hoy: c.precio.t,
    end,
    techos: c.ciclos.map((x) => x.techo),
    suelos: c.ciclos.filter((x) => x.suelo).map((x) => x.suelo),
  });
  // Todo (de 2011 al final de la proyección) o el ciclo actual (desde un año antes del último halving).
  const ranges = { all: [0, lastIndex], now: [Math.max(0, (c.halvings.at(-1).t - 365 * CY_DAY - t0) / CY_DAY), lastIndex] };
  const show = (id) => {
    chart.timeScale().setVisibleLogicalRange({ from: ranges[id][0], to: ranges[id][1] });
    document.querySelectorAll('[data-cy-range]').forEach((b) => b.classList.toggle('is-on', b.dataset.cyRange === id));
  };
  document.querySelectorAll('[data-cy-range]').forEach((b) => b.addEventListener('click', () => show(b.dataset.cyRange)));
  show(window.matchMedia('(max-width: 760px)').matches ? 'now' : 'all');
}

async function initCycle() {
  const msg = document.querySelector('[data-cy-msg]');
  if (!msg || !session.get()) return;
  let c;
  try {
    const body = await apiJson(API.ciclo, 10 * 60_000);
    if (body.code === 'no_session') return logout(true);
    if (!body.ok) throw new Error(body.code);
    c = body.ciclo;
  } catch (err) {
    logWeb('ciclo', err);
    msg.textContent = err.message === 'no_deposit' ? `Deposita ${MIN_DEPOSIT} ${DEPOSIT_COINS} en ${EXCHANGE_NAME} para desbloquear el ciclo de Bitcoin.` : 'No hemos podido calcular el ciclo. Inténtalo en unos minutos.';
    return;
  }
  msg.hidden = true;
  document.querySelector('[data-cy]').hidden = false;
  cyRenderCards(c);
  cyRenderPhases(c);
  cyRenderScenarios(c);
  cyRenderTable(c);
  cyRenderChart(c);
}

// Elementos SVG (gráficos y el icono del buscador).
function svgEl(tag, attrs = {}) {
  // El espacio de nombres escrito aquí: svgEl también se usa al arrancar (buildLive).
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

/* ==========================================================================
   Volume Profile anclado (/socios/volumen/): velas de futuros de OKX desde el
   navegador (volumen en USDT) y, desde la vela del ancla hasta la última, el
   volumen repartido por niveles de precio: POC (el nivel con más volumen) y
   área de valor (el 70 % del volumen alrededor del POC: VAH y VAL). Se ancla
   con los botones o pulsando una vela. Gráfico: Lightweight Charts.
   ========================================================================== */
const VP_OKX = 'https://www.okx.com/api/v5/market';
const VP_TFS = { '5m': { bar: '5m', sec: 300 }, '15m': { bar: '15m', sec: 900 }, '1H': { bar: '1H', sec: 3600 }, '4H': { bar: '4H', sec: 14_400 }, '1D': { bar: '1Dutc', sec: 86_400 } };
const VP_DEFAULT_ANCHOR = { '5m': 'hoy', '15m': 'semana', '1H': 'semana', '4H': 'mes', '1D': 'maximo' };
const VP_ROWS = 70;
const VP_VALUE_AREA = 0.7;
const vp = { chart: null, candles: null, prim: null, bars: [], coin: 'BTC', tf: '15m', anchor: null, anchorMode: null, seq: 0, timer: null };

// Reparte el volumen de cada vela entre los niveles de precio que toca.
function vpCompute(bars, rows = VP_ROWS, va = VP_VALUE_AREA) {
  if (!bars.length) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of bars) {
    lo = Math.min(lo, b.l);
    hi = Math.max(hi, b.h);
  }
  if (!(hi > lo)) hi = lo * 1.001 + 1e-9;
  const step = (hi - lo) / rows;
  const up = new Array(rows).fill(0);
  const dn = new Array(rows).fill(0);
  for (const b of bars) {
    const side = b.c >= b.o ? up : dn;
    const range = b.h - b.l;
    if (range <= 0) {
      side[Math.min(rows - 1, Math.floor((b.c - lo) / step))] += b.v;
      continue;
    }
    const i0 = Math.max(0, Math.floor((b.l - lo) / step));
    const i1 = Math.min(rows - 1, Math.floor((b.h - lo) / step));
    for (let i = i0; i <= i1; i++) {
      const a = Math.max(b.l, lo + i * step);
      const z = Math.min(b.h, lo + (i + 1) * step);
      if (z > a) side[i] += (b.v * (z - a)) / range;
    }
  }
  const total = up.map((u, i) => u + dn[i]);
  const sum = total.reduce((s, v) => s + v, 0);
  let poc = 0;
  for (let i = 1; i < rows; i++) if (total[i] > total[poc]) poc = i;
  // Área de valor: desde el POC, se suma el lado (arriba o abajo) con más volumen.
  let a = poc;
  let z = poc;
  let acc = total[poc];
  while (acc < sum * va && (a > 0 || z < rows - 1)) {
    const below = a > 0 ? total[a - 1] : -1;
    const above = z < rows - 1 ? total[z + 1] : -1;
    if (above >= below) acc += total[++z];
    else acc += total[--a];
  }
  return { lo, hi, step, up, dn, total, sum, poc, val: a, vah: z, pocPrice: lo + (poc + 0.5) * step, vahPrice: lo + (z + 1) * step, valPrice: lo + a * step, max: Math.max(...total) };
}

class VpPrimitive {
  constructor() {
    this.d = null;
    this.views = [
      { zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this.drawBack(target) }) },
      { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.drawTop(target) }) },
    ];
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart;
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.chart = null;
  }

  paneViews() {
    return this.views;
  }

  set(d) {
    this.d = d;
    this.requestUpdate?.();
  }

  geometry(W) {
    const xa = this.chart.timeScale().logicalToCoordinate(this.d.anchorIndex);
    if (xa === null) return null;
    const left = Math.max(0, xa);
    const width = Math.max(0, W - left);
    return { xa, left, maxW: Math.min(width, Math.max(140, width * 0.55)) };
  }

  drawBack(target) {
    if (!this.d?.p) return;
    const { p } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const g = this.geometry(mediaSize.width);
      if (!g) return;
      // Área de valor de fondo
      const yVah = this.series.priceToCoordinate(p.vahPrice);
      const yVal = this.series.priceToCoordinate(p.valPrice);
      if (yVah !== null && yVal !== null) {
        ctx.fillStyle = 'rgba(139, 123, 255, 0.07)';
        ctx.fillRect(g.left, yVah, mediaSize.width - g.left, yVal - yVah);
      }
      for (let i = 0; i < p.total.length; i++) {
        if (!p.total[i]) continue;
        const y0 = this.series.priceToCoordinate(p.lo + (i + 1) * p.step);
        const y1 = this.series.priceToCoordinate(p.lo + i * p.step);
        if (y0 === null || y1 === null) continue;
        const h = Math.max(1, y1 - y0 - 1);
        const inVa = i >= p.val && i <= p.vah;
        const wUp = (p.up[i] / p.max) * g.maxW;
        const wDn = (p.dn[i] / p.max) * g.maxW;
        ctx.fillStyle = i === p.poc ? 'rgba(245, 197, 66, 0.85)' : inVa ? 'rgba(34, 201, 138, 0.55)' : 'rgba(34, 201, 138, 0.22)';
        ctx.fillRect(g.left, y0, wUp, h);
        ctx.fillStyle = i === p.poc ? 'rgba(245, 197, 66, 0.6)' : inVa ? 'rgba(240, 82, 82, 0.55)' : 'rgba(240, 82, 82, 0.22)';
        ctx.fillRect(g.left + wUp, y0, wDn, h);
      }
    });
  }

  drawTop(target) {
    if (!this.d?.p) return;
    const { p, fmt } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const g = this.geometry(mediaSize.width);
      if (!g) return;
      const W = mediaSize.width;
      const line = (price, color, dash, label) => {
        const y = this.series.priceToCoordinate(price);
        if (y === null) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = dash.length ? 1 : 1.5;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(g.left, Math.round(y) + 0.5);
        ctx.lineTo(W, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '600 11px Geist, system-ui, sans-serif';
        const text = `${label} ${fmt(price)}`;
        const w = ctx.measureText(text).width + 10;
        ctx.fillStyle = 'rgba(10, 10, 15, 0.85)';
        ctx.fillRect(W - w - 4, y - 9, w, 18);
        ctx.fillStyle = color;
        ctx.textAlign = 'right';
        ctx.fillText(text, W - 9, y + 4);
        ctx.restore();
      };
      line(p.vahPrice, 'rgba(195, 193, 255, 0.95)', [5, 4], 'VAH');
      line(p.valPrice, 'rgba(195, 193, 255, 0.95)', [5, 4], 'VAL');
      line(p.pocPrice, '#f5c542', [], 'POC');
      // Ancla
      if (g.xa >= 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 197, 66, 0.8)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.round(g.xa) + 0.5, 0);
        ctx.lineTo(Math.round(g.xa) + 0.5, mediaSize.height);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '700 11px Geist, system-ui, sans-serif';
        const w = ctx.measureText('⚓ Ancla').width + 12;
        ctx.fillStyle = 'rgba(245, 197, 66, 0.95)';
        ctx.fillRect(g.xa - w / 2, 6, w, 18);
        ctx.fillStyle = '#0a0a0f';
        ctx.textAlign = 'center';
        ctx.fillText('⚓ Ancla', g.xa, 19);
        ctx.restore();
      }
    });
  }
}

// Velas de un gráfico (Volume Profile, Fibonacci, EMA 200): primero de
// nuestro servidor (/api/mercado/velas, que las pide a OKX: no depende de
// desde dónde se conecte el socio); si falla, directamente de OKX. Si las dos
// fallan, se avisa al servidor (registro «web_error») y se lanza el error.
async function vpFetch(coin, tf, tfs = VP_TFS, morePages = 3) {
  try {
    return await vpFetchApi(coin, tf, morePages);
  } catch {
    try {
      return await vpFetchOkx(coin, tf, tfs, morePages);
    } catch (err) {
      chartFailReport(coin, tf, err);
      throw err;
    }
  }
}

async function vpFetchApi(coin, tf, morePages) {
  const res = await fetch(`${API.velas}?moneda=${encodeURIComponent(coin)}&tf=${encodeURIComponent(tf)}&paginas=${morePages}`, { headers: { Authorization: `Bearer ${session.get()}` } });
  const body = await res.json();
  if (!body.ok || body.moneda !== coin || !Array.isArray(body.velas) || !body.velas.length) throw new Error(body.code || 'velas');
  return body.velas.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
}

async function vpFetchOkx(coin, tf, tfs, morePages) {
  const inst = `${coin}-USDT-SWAP`;
  const bar = tfs[tf].bar;
  const get = async (path) => {
    const res = await fetch(`${VP_OKX}/${path}`);
    const body = await res.json();
    if (body.code !== '0' || !Array.isArray(body.data)) throw new Error(`okx ${body.code || res.status}`);
    return body.data;
  };
  let rows = await get(`candles?instId=${inst}&bar=${bar}&limit=300`);
  // Más historia (hasta ~600 velas): history-candles da 100 por consulta.
  for (let i = 0; i < morePages && rows.length; i++) {
    const older = await get(`history-candles?instId=${inst}&bar=${bar}&limit=100&after=${rows.at(-1)[0]}`).catch(() => [] /* sin log: velas antiguas opcionales: el gráfico sale con las que hay */);
    if (!older.length) break;
    rows = rows.concat(older);
  }
  const map = new Map();
  for (const r of rows) {
    const b = { t: Number(r[0]) / 1000, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[7]) };
    if ([b.t, b.o, b.h, b.l, b.c].every(Number.isFinite) && b.v >= 0) map.set(b.t, b);
  }
  if (!map.size) throw new Error('okx vacío');
  return [...map.values()].sort((a, b) => a.t - b.t);
}

// Velas que no cargan: al servidor (una vez por moneda y temporalidad), para
// verlo en los registros y en la revisión diaria. Sin datos del socio.
const chartFails = new Set();
function chartFailReport(coin, tf, err) {
  const key = `${coin}:${tf}`;
  if (chartFails.has(key) || chartFails.size >= 5 || navigator.webdriver || !navigator.sendBeacon) return;
  chartFails.add(key);
  try {
    navigator.sendBeacon(API.error, JSON.stringify({ p: location.pathname, m: `Velas sin cargar: ${coin} ${tf} (${String(err?.message || err).slice(0, 60)})`, s: '', l: null, t: 'error' }));
  } catch { /* sin log: es el propio envío de errores */ }
}

// Al cambiar de moneda o temporalidad: el gráfico vacío y «Cargando velas…»
// (nada de la moneda anterior a la vista). Si no cargan: el gráfico vacío y
// el aviso con la moneda.
function chartLoading(msg, series, prim) {
  msg.textContent = 'Cargando velas…';
  msg.hidden = false;
  for (const x of series) x?.setData([]);
  prim?.set(null);
}
function chartFailed(msg, series, prim, coin, blanks = []) {
  for (const x of series) x?.setData([]);
  prim?.set(null);
  // Nada de cifras de la moneda anterior.
  for (const sel of blanks) document.querySelectorAll(sel).forEach((el) => (el.textContent = '—'));
  msg.textContent = `No hemos podido cargar las velas de ${coin}. Lo volvemos a intentar solo en 30 segundos.`;
  msg.hidden = false;
}

// Índice de la vela del ancla según el botón (o el de antes, si se pulsó una vela).
function vpAnchorIndex(mode) {
  const bars = vp.bars;
  if (!bars.length) return 0;
  const firstFrom = (t) => {
    const i = bars.findIndex((b) => b.t >= t);
    return i < 0 ? bars.length - 1 : i;
  };
  // Hoy, esta semana o este mes; si acaba de empezar (menos de 12 velas), el anterior.
  const start = (back) => {
    const now = new Date();
    if (mode === 'hoy') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    if (mode === 'semana') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - 7 * back);
    return new Date(now.getFullYear(), now.getMonth() - back, 1);
  };
  if (mode === 'hoy' || mode === 'semana' || mode === 'mes') {
    let i = firstFrom(start(0).getTime() / 1000);
    if (bars.length - i < 12) i = firstFrom(start(1).getTime() / 1000);
    return i;
  }
  const recent = Math.max(0, bars.length - 200);
  let best = recent;
  for (let i = recent; i < bars.length; i++) {
    if (mode === 'maximo' ? bars[i].h > bars[best].h : bars[i].l < bars[best].l) best = i;
  }
  return best;
}

function vpRender({ fit = false } = {}) {
  const bars = vp.bars;
  if (!bars.length) return;
  let idx = vp.anchor !== null ? bars.findIndex((b) => b.t >= vp.anchor) : -1;
  if (idx < 0) idx = vpAnchorIndex(vp.anchorMode || VP_DEFAULT_ANCHOR[vp.tf]);
  vp.anchor = bars[idx].t;
  const p = vpCompute(bars.slice(idx));
  const fmt = (n) => xzPrice(n, vp.coin);
  vp.candles.setData(bars.map((b) => ({ time: xzLocal(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
  vp.prim.set({ p, anchorIndex: idx, fmt });
  if (fit) {
    priceRefit(vp.chart);
    vp.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, Math.min(idx - 20, bars.length - 160)), to: bars.length + 4 });
  }
  document.querySelectorAll('[data-vp-anchor]').forEach((b) => b.classList.toggle('is-on', b.dataset.vpAnchor === vp.anchorMode));
  const last = bars.at(-1).c;
  setText('[data-vp-poc]', fmt(p.pocPrice));
  setText('[data-vp-vah]', fmt(p.vahPrice));
  setText('[data-vp-val]', fmt(p.valPrice));
  setText('[data-vp-price]', fmt(last));
  setText('[data-vp-vol]', p.sum >= 1e6 ? `${formatNumber(Math.round(p.sum / 1e6))} M USDT` : `${formatNumber(Math.round(p.sum))} USDT`);
  setText('[data-vp-anchor-at]', `${new Date(bars[idx].t * 1000).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${formatNumber(bars.length - idx)} velas`);
  const where = last > p.vahPrice ? 'por encima del área de valor: fuerza compradora; el VAH puede hacer de soporte.' : last < p.valPrice ? 'por debajo del área de valor: fuerza vendedora; el VAL puede hacer de resistencia.' : `dentro del área de valor, ${last >= p.pocPrice ? 'por encima' : 'por debajo'} del POC.`;
  setText('[data-vp-read]', `${vp.coin} está ${where}`);
}

async function vpLoad({ fresh = false } = {}) {
  clearTimeout(vp.timer);
  const seq = ++vp.seq;
  const msg = document.querySelector('[data-vp-msg]');
  const status = document.querySelector('[data-vp-status]');
  const dot = document.querySelector('[data-vp-dot]');
  if (fresh) chartLoading(msg, [vp.candles], vp.prim);
  try {
    const bars = await vpFetch(vp.coin, vp.tf);
    if (seq !== vp.seq) return;
    if (!bars.length) throw new Error('vacío');
    vp.bars = bars;
    if (XZ_DECIMALS[vp.coin] === undefined) XZ_DECIMALS[vp.coin] = decimalsFor(bars.at(-1).c);
    const dec = XZ_DECIMALS[vp.coin];
    vp.candles.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
    msg.hidden = true;
    vpRender({ fit: fresh });
    status.textContent = `${vp.coin}/USDT · ${vp.tf === '1H' ? '1h' : vp.tf === '4H' ? '4h' : vp.tf} · actualizado ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
    dot.dataset.state = 'on';
  } catch { // sin log: chartFailed manda «Velas sin cargar» al registro
    if (seq !== vp.seq) return;
    if (!vp.bars.length) chartFailed(msg, [vp.candles], vp.prim, vp.coin, ['[data-vp-poc]', '[data-vp-vah]', '[data-vp-val]', '[data-vp-vol]', '[data-vp-price]', '[data-vp-read]']);
    status.textContent = 'Sin conexión, reintentando…';
    dot.dataset.state = 'wait';
  }
  vp.timer = setTimeout(() => {
    if (!document.hidden) vpLoad();
    else vp.timer = setTimeout(() => vpLoad(), 30_000);
  }, 30_000);
}

function initVolumeProfile() {
  const box = document.querySelector('[data-vp-chart]');
  const L = window.LightweightCharts;
  if (!box || !L || !session.get()) return;
  const grid = 'rgba(255, 255, 255, 0.04)';
  vp.chart = L.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#0a0a0f' }, textColor: '#a4a4b0', fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)' },
    timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true, secondsVisible: false, rightOffset: 4 },
    crosshair: { mode: L.CrosshairMode.Normal },
    localization: { locale: 'es-ES', priceFormatter: (price) => xzPrice(price, vp.coin) },
  });
  vp.candles = vp.chart.addSeries(L.CandlestickSeries, { upColor: '#22c98a', downColor: '#f05252', borderVisible: false, wickUpColor: '#22c98a', wickDownColor: '#f05252' });
  vp.prim = new VpPrimitive();
  vp.candles.attachPrimitive(vp.prim);
  // Pulsar una vela: el ancla pasa a esa vela.
  vp.chart.subscribeClick((param) => {
    if (param.logical == null || !vp.bars.length) return;
    const i = Math.max(0, Math.min(vp.bars.length - 1, Math.round(param.logical)));
    vp.anchor = vp.bars[i].t;
    vp.anchorMode = null;
    vpRender();
  });
  const pick = (attr, apply) =>
    document.querySelectorAll(`[${attr}]`).forEach((b) =>
      b.addEventListener('click', () => {
        document.querySelectorAll(`[${attr}]`).forEach((x) => x.classList.toggle('is-on', x === b));
        apply(b);
      })
    );
  const coins = document.querySelector('[data-vp-coins]');
  initCoinMore(coins, 'data-vp-coin');
  coins.addEventListener('click', (event) => {
    const b = event.target.closest('[data-vp-coin]');
    if (!b || b.dataset.vpCoin === vp.coin) return;
    coins.querySelectorAll('[data-vp-coin]').forEach((x) => x.classList.toggle('is-on', x === b));
    vp.coin = b.dataset.vpCoin;
    vp.bars = [];
    vp.anchor = null;
    vpLoad({ fresh: true });
  });
  pick('data-vp-tf', (b) => {
    vp.tf = b.dataset.vpTf;
    vp.bars = [];
    vp.anchor = null;
    vp.anchorMode = VP_DEFAULT_ANCHOR[vp.tf];
    vpLoad({ fresh: true });
  });
  pick('data-vp-anchor', (b) => {
    vp.anchorMode = b.dataset.vpAnchor;
    vp.anchor = null;
    vpRender({ fit: true });
  });
  vp.anchorMode = VP_DEFAULT_ANCHOR[vp.tf];
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && vp.bars.length) vpLoad();
  });
  vpLoad({ fresh: true });
}

/* ==========================================================================
   Fibonacci (/socios/fibonacci/): el indicador «XZ TRADERS <> Fibonacci» de
   TradingView (Pine v6), traducido. En la última vela: máximo y mínimo de
   las últimas `lookback` velas; si el máximo es más reciente, impulso
   alcista y el retroceso se mide desde arriba (precio = máx − rango × r);
   si no, desde abajo (mín + rango × r). Líneas desde el swing más antiguo
   hasta `extendR` velas a la derecha, zona dorada 0,618–0,65, extensiones
   1,272 / 1,618 opcionales y la línea punteada del mínimo al máximo.
   Velas de OKX (vpFetch) y Lightweight Charts.
   ========================================================================== */
const FIB_TFS = { '1m': { bar: '1m', sec: 60 }, ...VP_TFS };
const fib = { chart: null, candles: null, prim: null, bars: [], coin: 'BTC', tf: '15m', lookback: 150, extendR: 30, showGP: true, showExt: false, showPrice: true, seq: 0, timer: null };

function fibColor(r) {
  if (r === 0.618 || r === 0.65) return '#FFD600';
  if (r === 0.5) return '#FFFFFF';
  if (r === 0 || r === 1) return '#9E9E9E';
  if (r > 1) return '#FF6D00';
  return '#2962FF';
}

// La lógica del Pine, sobre la última vela.
function fibCompute(bars, { lookback, showExt }) {
  const n = bars.length;
  if (!n) return null;
  const len = Math.min(lookback, n);
  const last = n - 1;
  let hi = last;
  let lo = last;
  // ta.highest/lowestbars: la vela más reciente gana en empate (se recorre de la última hacia atrás).
  for (let i = last; i > last - len; i--) {
    if (bars[i].h > bars[hi].h) hi = i;
    if (bars[i].l < bars[lo].l) lo = i;
  }
  const hh = bars[hi].h;
  const ll = bars[lo].l;
  const upSwing = hi > lo;
  const rng = hh - ll;
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.65, 0.786, 1];
  if (showExt) ratios.push(1.272, 1.618);
  return {
    hi,
    lo,
    hh,
    ll,
    upSwing,
    x1: Math.min(hi, lo),
    levels: ratios.map((r) => ({ r, price: upSwing ? hh - rng * r : ll + rng * r, color: fibColor(r) })),
    gp: [upSwing ? hh - rng * 0.618 : ll + rng * 0.618, upSwing ? hh - rng * 0.65 : ll + rng * 0.65],
  };
}

class FibPrimitive {
  constructor() {
    this.d = null;
    this.views = [
      { zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this.drawBack(target) }) },
      { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.drawTop(target) }) },
    ];
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart;
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.chart = null;
  }

  paneViews() {
    return this.views;
  }

  set(d) {
    this.d = d;
    this.requestUpdate?.();
  }

  x(i) {
    return this.chart.timeScale().logicalToCoordinate(i);
  }

  drawBack(target) {
    const f = this.d?.f;
    if (!f || !this.d.showGP) return;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const a = this.x(f.x1);
      const b = this.x(this.d.x2);
      const y1 = this.series.priceToCoordinate(Math.max(...f.gp));
      const y2 = this.series.priceToCoordinate(Math.min(...f.gp));
      if (a === null || b === null || y1 === null || y2 === null) return;
      ctx.fillStyle = 'rgba(255, 214, 0, 0.15)';
      ctx.fillRect(a, y1, b - a, y2 - y1);
      ctx.strokeStyle = 'rgba(255, 214, 0, 0.4)';
      ctx.lineWidth = 1;
      ctx.strokeRect(a + 0.5, y1 + 0.5, b - a - 1, y2 - y1 - 1);
    });
  }

  drawTop(target) {
    const f = this.d?.f;
    if (!f) return;
    const { x2, fmt, showPrice } = this.d;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const a = this.x(f.x1);
      const b = this.x(x2);
      if (a === null || b === null) return;
      ctx.save();
      ctx.font = '600 11px Geist, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      for (const lv of f.levels) {
        const y = this.series.priceToCoordinate(lv.price);
        if (y === null) continue;
        ctx.strokeStyle = lv.color;
        ctx.lineWidth = lv.r === 0.618 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(a, Math.round(y) + 0.5);
        ctx.lineTo(b, Math.round(y) + 0.5);
        ctx.stroke();
        const text = `${String(lv.r)}${showPrice ? `  (${fmt(lv.price)})` : ''}`;
        const w = ctx.measureText(text).width;
        const tx = Math.min(b + 6, mediaSize.width - w - 4);
        ctx.fillStyle = 'rgba(10, 10, 15, 0.7)';
        ctx.fillRect(tx - 3, y - 8, w + 6, 16);
        ctx.fillStyle = lv.color;
        ctx.fillText(text, tx, y);
      }
      // Línea punteada del mínimo al máximo
      const xl = this.x(f.lo);
      const xh = this.x(f.hi);
      const yl = this.series.priceToCoordinate(f.ll);
      const yh = this.series.priceToCoordinate(f.hh);
      if (xl !== null && xh !== null && yl !== null && yh !== null) {
        ctx.strokeStyle = 'rgba(158, 158, 158, 0.7)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(xl, yl);
        ctx.lineTo(xh, yh);
        ctx.stroke();
      }
      ctx.restore();
    });
  }
}

function fibRender({ fit = false } = {}) {
  const bars = fib.bars;
  if (!bars.length) return;
  const f = fibCompute(bars, fib);
  const fmt = (n) => xzPrice(n, fib.coin);
  const x2 = bars.length - 1 + fib.extendR;
  fib.candles.setData(bars.map((b) => ({ time: xzLocal(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
  fib.prim.set({ f, x2, fmt, showGP: fib.showGP, showPrice: fib.showPrice });
  // Sitio a la derecha para las líneas extendidas y sus etiquetas.
  fib.chart.timeScale().applyOptions({ rightOffset: fib.extendR + 14 });
  if (fit) {
    priceRefit(fib.chart);
    fib.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, Math.min(f.x1 - 15, bars.length - 120)), to: x2 + 14 });
  }
  const last = bars.at(-1).c;
  setText('[data-fib-title]', `Niveles · ${f.upSwing ? 'impulso alcista' : 'impulso bajista'}`);
  const list = document.querySelector('[data-fib-levels]');
  list.replaceChildren(
    ...[...f.levels]
      .sort((a, b) => b.price - a.price)
      .map((lv) => {
        const li = el('li', lv.r === 0.618 || lv.r === 0.65 ? 'is-gold' : '');
        const dot = el('i');
        dot.style.background = lv.color;
        const name = el('span', '', String(lv.r).replace('.', ','));
        name.prepend(dot);
        li.append(name, el('b', '', fmt(lv.price)));
        return li;
      })
  );
  // Dónde está el precio respecto a los niveles.
  const sorted = [...f.levels].sort((a, b) => a.price - b.price);
  const below = [...sorted].reverse().find((lv) => lv.price <= last);
  const above = sorted.find((lv) => lv.price > last);
  const inGold = last <= Math.max(...f.gp) && last >= Math.min(...f.gp);
  const when = (i) => new Date(bars[i].t * 1000).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const swing = f.upSwing ? `Swing alcista: del mínimo ${fmt(f.ll)} (${when(f.lo)}) al máximo ${fmt(f.hh)} (${when(f.hi)}).` : `Swing bajista: del máximo ${fmt(f.hh)} (${when(f.hi)}) al mínimo ${fmt(f.ll)} (${when(f.lo)}).`;
  const pos = inGold ? `${fib.coin} está en la zona dorada (${fmt(last)}).` : below && above ? `${fib.coin} (${fmt(last)}) está entre ${String(below.r).replace('.', ',')} y ${String(above.r).replace('.', ',')}.` : `${fib.coin} (${fmt(last)}) está fuera del swing.`;
  setText('[data-fib-read]', `${swing} ${pos}`);
}

async function fibLoad({ fresh = false } = {}) {
  clearTimeout(fib.timer);
  const seq = ++fib.seq;
  const msg = document.querySelector('[data-fib-msg]');
  const status = document.querySelector('[data-fib-status]');
  const dot = document.querySelector('[data-fib-dot]');
  if (fresh) chartLoading(msg, [fib.candles], fib.prim);
  try {
    const bars = await vpFetch(fib.coin, fib.tf, FIB_TFS);
    if (seq !== fib.seq) return;
    if (!bars.length) throw new Error('vacío');
    fib.bars = bars;
    if (XZ_DECIMALS[fib.coin] === undefined) XZ_DECIMALS[fib.coin] = decimalsFor(bars.at(-1).c);
    const dec = XZ_DECIMALS[fib.coin];
    fib.candles.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
    msg.hidden = true;
    fibRender({ fit: fresh });
    status.textContent = `${fib.coin}/USDT · ${fib.tf === '1H' ? '1h' : fib.tf === '4H' ? '4h' : fib.tf} · actualizado ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
    dot.dataset.state = 'on';
  } catch { // sin log: chartFailed manda «Velas sin cargar» al registro
    if (seq !== fib.seq) return;
    if (!fib.bars.length) chartFailed(msg, [fib.candles], fib.prim, fib.coin, ['[data-fib-read]']);
    status.textContent = 'Sin conexión, reintentando…';
    dot.dataset.state = 'wait';
  }
  fib.timer = setTimeout(() => (document.hidden ? (fib.timer = setTimeout(() => fibLoad(), 30_000)) : fibLoad()), 30_000);
}

function initFibonacci() {
  const box = document.querySelector('[data-fib-chart]');
  const L = window.LightweightCharts;
  if (!box || !L || !session.get()) return;
  const grid = 'rgba(255, 255, 255, 0.04)';
  fib.chart = L.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#0a0a0f' }, textColor: '#a4a4b0', fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)' },
    timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true, secondsVisible: false, rightOffset: 44 },
    crosshair: { mode: L.CrosshairMode.Normal },
    localization: { locale: 'es-ES', priceFormatter: (price) => xzPrice(price, fib.coin) },
  });
  fib.candles = fib.chart.addSeries(L.CandlestickSeries, { upColor: '#22c98a', downColor: '#f05252', borderVisible: false, wickUpColor: '#22c98a', wickDownColor: '#f05252' });
  fib.prim = new FibPrimitive();
  fib.candles.attachPrimitive(fib.prim);

  const coins = document.querySelector('[data-fib-coins]');
  initCoinMore(coins, 'data-fib-coin');
  coins.addEventListener('click', (event) => {
    const b = event.target.closest('[data-fib-coin]');
    if (!b || b.dataset.fibCoin === fib.coin) return;
    coins.querySelectorAll('[data-fib-coin]').forEach((x) => x.classList.toggle('is-on', x === b));
    fib.coin = b.dataset.fibCoin;
    fib.bars = [];
    fibLoad({ fresh: true });
  });
  document.querySelector('[data-fib-tfs]').addEventListener('click', (event) => {
    const b = event.target.closest('[data-fib-tf]');
    if (!b || b.dataset.fibTf === fib.tf) return;
    document.querySelectorAll('[data-fib-tf]').forEach((x) => x.classList.toggle('is-on', x === b));
    fib.tf = b.dataset.fibTf;
    fib.bars = [];
    fibLoad({ fresh: true });
  });
  const num = (sel, key, min, max) => {
    const input = document.querySelector(sel);
    input.addEventListener('change', () => {
      const v = Math.round(Number(input.value));
      fib[key] = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fib[key];
      input.value = fib[key];
      fibRender({ fit: true });
    });
  };
  num('[data-fib-lookback]', 'lookback', 10, 600);
  num('[data-fib-extend]', 'extendR', 0, 400);
  for (const [sel, key] of [['[data-fib-gp]', 'showGP'], ['[data-fib-ext]', 'showExt'], ['[data-fib-price]', 'showPrice']]) {
    document.querySelector(sel).addEventListener('change', (event) => {
      fib[key] = event.target.checked;
      fibRender();
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && fib.bars.length) fibLoad();
  });
  fibLoad({ fresh: true });
}

/* ==========================================================================
   EMA 200 (/socios/ema/): velas de OKX (vpFetch, ~1.200 para que la EMA
   salga como en TradingView) y la EMA de 200 cierres en dorado. Arranca con
   la media simple de las 200 primeras, como TradingView. Al lado: tendencia,
   distancia del precio, pendiente y último cruce.
   ========================================================================== */
const EMA_LEN = 200;
const ema200 = { chart: null, candles: null, line: null, bars: [], coin: 'BTC', tf: '15m', seq: 0, timer: null };

function emaOf(values, len) {
  const out = new Array(values.length).fill(null);
  if (values.length < len) return out;
  let sum = 0;
  for (let i = 0; i < len; i++) sum += values[i];
  let prev = sum / len;
  out[len - 1] = prev;
  const k = 2 / (len + 1);
  for (let i = len; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function emaRender({ fit = false } = {}) {
  const bars = ema200.bars;
  if (!bars.length) return;
  const fmt = (n) => xzPrice(n, ema200.coin);
  const e = emaOf(bars.map((b) => b.c), EMA_LEN);
  ema200.candles.setData(bars.map((b) => ({ time: xzLocal(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
  ema200.line.setData(bars.map((b, i) => (e[i] === null ? { time: xzLocal(b.t) } : { time: xzLocal(b.t), value: e[i] })));
  if (fit) {
    priceRefit(ema200.chart);
    ema200.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - 300), to: bars.length + 6 });
  }
  const n = bars.length - 1;
  const last = bars[n].c;
  const v = e[n];
  if (v === null) {
    setText('[data-ema-trend]', `Hacen falta ${EMA_LEN} velas para la EMA 200.`);
    return;
  }
  const above = last >= v;
  const trend = document.querySelector('[data-ema-trend]');
  trend.textContent = above ? `▲ Alcista: ${ema200.coin} está por encima de la EMA 200` : `▼ Bajista: ${ema200.coin} está por debajo de la EMA 200`;
  trend.className = `ema-trend ${above ? 'is-up' : 'is-down'}`;
  setText('[data-ema-value]', fmt(v));
  setText('[data-ema-price]', fmt(last));
  setText('[data-ema-dist]', cyPct(((last - v) / v) * 100));
  const back = Math.max(EMA_LEN - 1, n - 10);
  const slope = ((v - e[back]) / e[back]) * 100;
  setText('[data-ema-slope]', `${slope >= 0 ? '▲ sube' : '▼ baja'} ${cyPct(slope)} (10 velas)`);
  // Último cruce del cierre con la EMA.
  let cross = null;
  for (let i = n; i > EMA_LEN - 1; i--) {
    const a = bars[i].c >= e[i];
    const b = bars[i - 1].c >= e[i - 1];
    if (a !== b) {
      cross = { i, up: a };
      break;
    }
  }
  setText('[data-ema-cross]', cross ? `${cross.up ? '▲ al alza' : '▼ a la baja'} · ${new Date(bars[cross.i].t * 1000).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} (hace ${formatNumber(n - cross.i)} velas)` : 'sin cruces en lo cargado');
}

async function emaLoad({ fresh = false } = {}) {
  clearTimeout(ema200.timer);
  const seq = ++ema200.seq;
  const msg = document.querySelector('[data-ema-msg]');
  const status = document.querySelector('[data-ema-status]');
  const dot = document.querySelector('[data-ema-dot]');
  if (fresh) chartLoading(msg, [ema200.candles, ema200.line]);
  try {
    // Al refrescar, solo las últimas 300 velas (se unen con las que ya hay).
    const fetched = await vpFetch(ema200.coin, ema200.tf, FIB_TFS, fresh || !ema200.bars.length ? 9 : 0);
    if (seq !== ema200.seq) return;
    if (!fetched.length) throw new Error('vacío');
    const map = new Map(ema200.bars.map((b) => [b.t, b]));
    for (const b of fetched) map.set(b.t, b);
    ema200.bars = [...map.values()].sort((a, b) => a.t - b.t);
    if (XZ_DECIMALS[ema200.coin] === undefined) XZ_DECIMALS[ema200.coin] = decimalsFor(ema200.bars.at(-1).c);
    const dec = XZ_DECIMALS[ema200.coin];
    for (const s of [ema200.candles, ema200.line]) s.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
    msg.hidden = true;
    emaRender({ fit: fresh });
    status.textContent = `${ema200.coin}/USDT · ${ema200.tf === '1H' ? '1h' : ema200.tf === '4H' ? '4h' : ema200.tf} · actualizado ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
    dot.dataset.state = 'on';
  } catch { // sin log: chartFailed manda «Velas sin cargar» al registro
    if (seq !== ema200.seq) return;
    if (!ema200.bars.length) chartFailed(msg, [ema200.candles, ema200.line], null, ema200.coin, ['[data-ema-price]', '[data-ema-value]', '[data-ema-dist]', '[data-ema-slope]', '[data-ema-trend]', '[data-ema-cross]']);
    status.textContent = 'Sin conexión, reintentando…';
    dot.dataset.state = 'wait';
  }
  ema200.timer = setTimeout(() => (document.hidden ? (ema200.timer = setTimeout(() => emaLoad(), 30_000)) : emaLoad()), 30_000);
}

function initEma() {
  const box = document.querySelector('[data-ema-chart]');
  const L = window.LightweightCharts;
  if (!box || !L || !session.get()) return;
  const grid = 'rgba(255, 255, 255, 0.04)';
  ema200.chart = L.createChart(box, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#0a0a0f' }, textColor: '#a4a4b0', fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)' },
    timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true, secondsVisible: false, rightOffset: 6 },
    crosshair: { mode: L.CrosshairMode.Normal },
    localization: { locale: 'es-ES', priceFormatter: (price) => xzPrice(price, ema200.coin) },
  });
  ema200.candles = ema200.chart.addSeries(L.CandlestickSeries, { upColor: '#22c98a', downColor: '#f05252', borderVisible: false, wickUpColor: '#22c98a', wickDownColor: '#f05252' });
  ema200.line = ema200.chart.addSeries(L.LineSeries, { color: '#F5C542', lineWidth: 3, title: 'EMA 200', priceLineVisible: false, crosshairMarkerVisible: false });
  const coins = document.querySelector('[data-ema-coins]');
  initCoinMore(coins, 'data-ema-coin');
  coins.addEventListener('click', (event) => {
    const b = event.target.closest('[data-ema-coin]');
    if (!b || b.dataset.emaCoin === ema200.coin) return;
    coins.querySelectorAll('[data-ema-coin]').forEach((x) => x.classList.toggle('is-on', x === b));
    ema200.coin = b.dataset.emaCoin;
    ema200.bars = [];
    emaLoad({ fresh: true });
  });
  document.querySelector('[data-ema-tfs]').addEventListener('click', (event) => {
    const b = event.target.closest('[data-ema-tf]');
    if (!b || b.dataset.emaTf === ema200.tf) return;
    document.querySelectorAll('[data-ema-tf]').forEach((x) => x.classList.toggle('is-on', x === b));
    ema200.tf = b.dataset.emaTf;
    ema200.bars = [];
    emaLoad({ fresh: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ema200.bars.length) emaLoad();
  });
  emaLoad({ fresh: true });
}

/* ==========================================================================
   Ballenas (/socios/ballenas/): todo desde el navegador, con datos públicos.
   - Órdenes grandes a mercado de BTC (las que empujan el precio) en OKX
     (perpetuo y spot), Binance (futuros y spot) y Coinbase, por WebSocket.
     Las ejecuciones de una misma orden se juntan (mismo exchange, lado y
     milisegundo, u orden de Coinbase) antes de mirar su tamaño.
   - Presión: compras contra ventas de ballenas en la ventana elegida, y el
     neto por minuto en el gráfico (con el precio).
   - Grandes traders (top traders de OKX y Binance), muros del libro de OKX y
     transferencias on-chain grandes (blockchain.info).
   La última hora se guarda en el navegador para no empezar de cero al volver.
   ========================================================================== */
const WH_KEY = 'xz_ballenas';
const WH_KEEP_MS = 60 * 60_000;
const WH_FLOOR = 100_000; // lo mínimo que se guarda (el filtro decide qué se ve)
const WH_EX = { okx: 'OKX', okxs: 'OKX spot', bnf: 'Binance', bns: 'Binance spot', cb: 'Coinbase' };
const wh = { events: [], win: 15, min: 250_000, prices: new Map(), buf: new Map(), conn: {}, chart: null, hist: null, line: null, chain: [] };
const whUsd = (n) => (n >= 1e6 ? `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(n / 1e6)} M$` : `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(n / 1e3)}K $`);
const whBtc = (n) => `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n)} BTC`;

function whSave() {
  try {
    localStorage.setItem(WH_KEY, JSON.stringify(wh.events.slice(-400)));
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
}

function whLoad() {
  try {
    const list = JSON.parse(localStorage.getItem(WH_KEY) || '[]');
    const from = Date.now() - WH_KEEP_MS;
    wh.events = list.filter((e) => e && e.t > from && Number.isFinite(e.usd) && WH_EX[e.ex] && (e.side === 'buy' || e.side === 'sell'));
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
}

// Una ejecución: se junta con las de la misma orden y, al cerrarse (300 ms), se mira el tamaño.
function whFill(ex, key, side, btc, px, t) {
  if (!(btc > 0 && px > 0)) return;
  const minute = Math.floor(t / 60_000) * 60_000;
  wh.prices.set(minute, px);
  const k = `${ex}:${key}:${side}`;
  const cur = wh.buf.get(k) || { ex, side, btc: 0, usd: 0, px, t, at: Date.now() };
  cur.btc += btc;
  cur.usd += btc * px;
  cur.px = px;
  wh.buf.set(k, cur);
}

function whFlush() {
  const now = Date.now();
  let added = false;
  for (const [k, o] of wh.buf) {
    if (now - o.at < 300) continue;
    wh.buf.delete(k);
    if (o.usd < WH_FLOOR) continue;
    wh.events.push({ ex: o.ex, side: o.side, btc: Math.round(o.btc * 1000) / 1000, usd: Math.round(o.usd), px: o.px, t: o.t });
    added = true;
  }
  if (added) {
    const from = now - WH_KEEP_MS;
    wh.events = wh.events.filter((e) => e.t > from).sort((a, b) => a.t - b.t);
    whSave();
    whRender();
  }
}

function whConn(id, state) {
  wh.conn[id] = state;
  const names = { okx: 'OKX', bn: 'Binance', cb: 'Coinbase', chain: 'Blockchain' };
  const el2 = document.querySelector('[data-wh-conn]');
  if (!el2) return;
  el2.replaceChildren(
    ...Object.entries(names).map(([k, n]) => {
      const s = el('span', `wh-conn__i is-${wh.conn[k] || 'wait'}`);
      s.append(el('i'), document.createTextNode(n));
      return s;
    })
  );
}

// WebSocket con reconexión.
function whSocket(id, url, { onOpen, onMessage, ping }) {
  let tries = 0;
  const open = () => {
    let ws;
    try {
      ws = new WebSocket(url);
    } catch { // sin log: navegador sin WebSocket: se marca desconectado
      whConn(id, 'off');
      return;
    }
    let timer = null;
    ws.onopen = () => {
      tries = 0;
      whConn(id, 'on');
      onOpen?.(ws);
      if (ping) timer = setInterval(() => ws.readyState === 1 && ws.send(ping), 25_000);
    };
    ws.onmessage = (event) => {
      try {
        onMessage(event.data);
      } catch (err) { logWeb('ballenas mensaje', err); }
    };
    ws.onclose = () => {
      clearInterval(timer);
      whConn(id, 'off');
      tries += 1;
      if (tries <= 8) setTimeout(open, Math.min(30_000, 1500 * tries));
    };
  };
  open();
}

function whConnect() {
  // OKX: perpetuo (contratos de 0,01 BTC) y spot. El canal trades ya agrupa por orden.
  whSocket('okx', OKX_WS, {
    onOpen: (ws) => ws.send(JSON.stringify({ op: 'subscribe', args: [{ channel: 'trades', instId: 'BTC-USDT-SWAP' }, { channel: 'trades', instId: 'BTC-USDT' }] })),
    ping: 'ping',
    onMessage: (data) => {
      if (data === 'pong') return;
      const m = JSON.parse(data);
      for (const d of m.data || []) {
        const swap = d.instId === 'BTC-USDT-SWAP';
        whFill(swap ? 'okx' : 'okxs', d.tradeId, d.side, Number(d.sz) * (swap ? 0.01 : 1), Number(d.px), Number(d.ts));
      }
    },
  });
  // Binance: futuros y spot (aggTrade; m = el comprador puso la orden límite → la orden a mercado es una venta).
  for (const [ex, url] of [
    ['bnf', 'wss://fstream.binance.com/ws/btcusdt@aggTrade'],
    ['bns', 'wss://stream.binance.com:9443/ws/btcusdt@aggTrade'],
  ]) {
    whSocket('bn', url, {
      onMessage: (data) => {
        const d = JSON.parse(data);
        if (d.e !== 'aggTrade') return;
        whFill(ex, d.T, d.m ? 'sell' : 'buy', Number(d.q), Number(d.p), Number(d.T));
      },
    });
  }
  // Coinbase: el lado que da es el de la orden límite; se juntan por la orden a mercado.
  whSocket('cb', 'wss://ws-feed.exchange.coinbase.com', {
    onOpen: (ws) => ws.send(JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['matches'] })),
    onMessage: (data) => {
      const d = JSON.parse(data);
      if (d.type !== 'match') return;
      whFill('cb', d.taker_order_id || d.trade_id, d.side === 'sell' ? 'buy' : 'sell', Number(d.size), Number(d.price), Date.parse(d.time));
    },
  });
  // On-chain: transferencias sin confirmar de 100 BTC o más.
  whSocket('chain', 'wss://ws.blockchain.info/inv', {
    onOpen: (ws) => ws.send(JSON.stringify({ op: 'unconfirmed_sub' })),
    ping: JSON.stringify({ op: 'ping' }),
    onMessage: (data) => {
      const m = JSON.parse(data);
      if (m.op === 'utx') whChainAdd(m.x);
    },
  });
  setInterval(whFlush, 250);
}

function whChainAdd(x) {
  if (!x || !/^[0-9a-f]{64}$/.test(String(x.hash))) return;
  const btc = (x.out || []).reduce((s, o) => s + (Number(o.value) || 0), 0) / 1e8;
  if (btc < 100 || wh.chain.some((c) => c.hash === x.hash)) return;
  wh.chain.unshift({ hash: x.hash, btc, t: (Number(x.time) || Date.now() / 1000) * 1000 });
  wh.chain = wh.chain.slice(0, 15);
  whRenderChain();
}

function whRenderChain() {
  const list = document.querySelector('[data-wh-chain]');
  const px = wh.events.at(-1)?.px || [...wh.prices.values()].at(-1) || 0;
  list.replaceChildren(
    ...wh.chain.map((c) => {
      const li = el('li', 'wh-chain__i');
      const a = el('a', '', `🐋 ${whBtc(c.btc)}`);
      a.href = `https://mempool.space/tx/${c.hash}`;
      a.target = '_blank';
      a.rel = 'noopener';
      li.append(a, el('span', '', px ? `≈ ${whUsd(c.btc * px)}` : ''), el('time', '', newsAgo(c.t)));
      return li;
    })
  );
  document.querySelector('[data-wh-chain-empty]').hidden = wh.chain.length > 0;
}

function whRender() {
  const now = Date.now();
  const shown = wh.events.filter((e) => e.usd >= wh.min);
  const inWin = shown.filter((e) => e.t >= now - wh.win * 60_000);
  const buy = inWin.filter((e) => e.side === 'buy').reduce((s, e) => s + e.usd, 0);
  const sell = inWin.filter((e) => e.side === 'sell').reduce((s, e) => s + e.usd, 0);
  const total = buy + sell;
  const share = total ? buy / total : 0.5;
  const verdict = document.querySelector('[data-wh-verdict]');
  const hero = document.querySelector('[data-wh-hero]');
  let state = 'flat';
  if (!total) verdict.textContent = 'Escuchando…';
  else if (share >= 0.58) {
    verdict.textContent = '🐋 Comprando';
    state = 'up';
  } else if (share <= 0.42) {
    verdict.textContent = '🐋 Vendiendo';
    state = 'down';
  } else verdict.textContent = '⚖️ Equilibrado';
  verdict.className = `wh-verdict is-${state}`;
  hero.dataset.state = state;
  setText('[data-wh-sub]', total ? `Últimos ${wh.win === 60 ? '60' : wh.win} min · ${Math.round(share * 100)} % compras · ${inWin.length} ${inWin.length === 1 ? 'orden' : 'órdenes'} de ballena` : `Sin órdenes de ${whUsd(wh.min)} o más en los últimos ${wh.win} min. En cuanto entre una, la verás aquí.`);
  setText('[data-wh-buy]', `Compras ${whUsd(buy)}`);
  setText('[data-wh-sell]', `Ventas ${whUsd(sell)}`);
  document.querySelector('[data-wh-bar]').style.width = `${total ? share * 100 : 50}%`;
  // Feed
  const feed = document.querySelector('[data-wh-feed]');
  feed.replaceChildren(
    ...shown
      .slice(-40)
      .reverse()
      .map((e) => {
        const li = el('li', `wh-feed__i is-${e.side}${e.usd >= 1e6 ? ' is-big' : ''}`);
        li.append(
          el('time', '', new Date(e.t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })),
          el('span', 'wh-feed__ex', WH_EX[e.ex]),
          el('b', 'wh-feed__side', e.side === 'buy' ? '▲ COMPRA' : '▼ VENTA'),
          el('span', 'wh-feed__btc', whBtc(e.btc)),
          el('strong', 'wh-feed__usd', whUsd(e.usd))
        );
        return li;
      })
  );
  document.querySelector('[data-wh-feed-empty]').hidden = shown.length > 0;
  whRenderChart(shown);
}

function whRenderChart(shown) {
  if (!wh.chart) return;
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const from = now - 59 * 60_000;
  const net = new Map();
  for (const e of shown) {
    const m = Math.floor(e.t / 60_000) * 60_000;
    if (m < from) continue;
    net.set(m, (net.get(m) || 0) + (e.side === 'buy' ? e.usd : -e.usd));
  }
  const bars = [];
  const line = [];
  let last = null;
  for (let m = from; m <= now; m += 60_000) {
    const v = net.get(m) || 0;
    const time = xzLocal(m / 1000);
    bars.push({ time, value: v, color: v >= 0 ? 'rgba(34, 201, 138, 0.85)' : 'rgba(240, 82, 82, 0.85)' });
    const p = wh.prices.get(m) ?? last;
    if (p) line.push({ time, value: p });
    last = p;
  }
  wh.hist.setData(bars);
  wh.line.setData(line);
}

// Grandes traders: los top traders de OKX, desde nuestra API (OKX no deja pedirlos desde el navegador).
async function whTopTraders() {
  const box = document.querySelector('[data-wh-top]');
  const card = (name, x, note) => {
    const d = el('div', 'wh-top__i');
    const head = el('div', 'wh-top__head');
    head.append(el('strong', '', name), el('span', x.largos >= 50 ? 'is-up' : 'is-down', `${formatNumber1(x.largos)} % largos`));
    const bar = el('div', 'wh-top__bar');
    const fill = el('i');
    fill.style.width = `${x.largos}%`;
    bar.append(fill);
    const ch = x.hace1h == null ? null : Math.round((x.largos - x.hace1h) * 10) / 10;
    d.append(head, bar, el('small', '', `${note}${ch == null ? '' : ` · ${ch >= 0 ? '▲' : '▼'} ${formatNumber1(Math.abs(ch))} pts en 1 h`}`));
    return d;
  };
  try {
    const body = await apiJson(API.ballenas, 2 * 60_000);
    if (!body.ok) throw new Error(body.code);
    const { posiciones, cuentas } = body.topTraders;
    box.replaceChildren(card('Top traders OKX · por dinero', posiciones, 'Cuánto capital tienen en largos'), card('Top traders OKX · por cuentas', cuentas, 'Cuántos de ellos están largos'));
  } catch (err) {
    logWeb('grandes traders', err);
    box.replaceChildren(el('p', 'rk-empty', 'No hemos podido cargar los grandes traders.'));
  }
}

async function whWalls() {
  const box = document.querySelector('[data-wh-walls]');
  try {
    const [swap, spot] = await Promise.all(
      [['BTC-USDT-SWAP', 0.01], ['BTC-USDT', 1]].map(([id, k]) =>
        fetch(`https://www.okx.com/api/v5/market/books?instId=${id}&sz=400`)
          .then((x) => x.json())
          .then((r) => ({ k, book: r.data?.[0] }))
      )
    );
    const buckets = { bids: new Map(), asks: new Map() };
    let mid = 0;
    for (const { k, book } of [swap, spot]) {
      if (!book) continue;
      mid ||= (Number(book.bids[0][0]) + Number(book.asks[0][0])) / 2;
      for (const side of ['bids', 'asks']) {
        for (const [p, sz] of book[side]) {
          // Entre el perpetuo y el spot hay unos dólares de diferencia: solo compras por debajo del precio y ventas por encima.
          if (side === 'bids' ? Number(p) > mid : Number(p) < mid) continue;
          // Compras hacia abajo y ventas hacia arriba: un muro no cruza el precio.
          const b = side === 'bids' ? Math.floor(Number(p) / 50) * 50 : Math.ceil(Number(p) / 50) * 50;
          buckets[side].set(b, (buckets[side].get(b) || 0) + Number(sz) * k);
        }
      }
    }
    const top = (side) => [...buckets[side].entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).sort((a, b) => b[0] - a[0]);
    const row = (p, btc, kind) => {
      const li = el('li', `wh-wall is-${kind}`);
      li.append(el('span', '', kind === 'ask' ? 'Venta' : 'Compra'), el('strong', '', formatPrice(p)), el('b', '', whBtc(btc)), el('small', '', `${((p / mid - 1) * 100).toFixed(2).replace('.', ',')} %`));
      return li;
    };
    const asks = el('ol', 'wh-walls__list');
    asks.append(...top('asks').map(([p, b]) => row(p, b, 'ask')));
    const midEl = el('p', 'wh-walls__mid', `Precio ${formatPrice(mid)}`);
    const bids = el('ol', 'wh-walls__list');
    bids.append(...top('bids').map(([p, b]) => row(p, b, 'bid')));
    box.replaceChildren(asks, midEl, bids, el('p', 'wh-walls__note', 'Las 3 zonas con más BTC esperando en el libro de OKX (perpetuo + spot), cerca del precio.'));
  } catch (err) {
    logWeb('libro de órdenes', err);
    box.replaceChildren(el('p', 'rk-empty', 'No hemos podido cargar el libro de órdenes.'));
  }
}

async function whChainInit() {
  try {
    const r = await fetch('https://blockchain.info/unconfirmed-transactions?format=json&cors=true').then((x) => x.json());
    for (const x of (r.txs || []).reverse()) whChainAdd(x);
  } catch { /* sin log: blockchain.info opcional: las ballenas salen sin la cadena */ }
}

function initWhales() {
  if (!document.querySelector('[data-wh-feed]') || !session.get()) return;
  whLoad();
  const L = window.LightweightCharts;
  const box = document.querySelector('[data-wh-chart]');
  if (L && box) {
    const grid = 'rgba(255, 255, 255, 0.04)';
    wh.chart = L.createChart(box, {
      autoSize: true,
      layout: { background: { type: 'solid', color: '#0a0a0f' }, textColor: '#a4a4b0', fontFamily: getComputedStyle(document.body).fontFamily },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      leftPriceScale: { visible: true, borderColor: 'rgba(255, 255, 255, 0.1)' },
      rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)' },
      timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true, secondsVisible: false, rightOffset: 1 },
      localization: { locale: 'es-ES' },
    });
    wh.hist = wh.chart.addSeries(L.HistogramSeries, { priceScaleId: 'left', priceFormat: { type: 'custom', formatter: (v) => `${v < 0 ? '−' : ''}${whUsd(Math.abs(v))}`, minMove: 1 }, priceLineVisible: false, lastValueVisible: false });
    wh.line = wh.chart.addSeries(L.LineSeries, { priceScaleId: 'right', color: '#ececf2', lineWidth: 2, priceLineVisible: false, priceFormat: { type: 'custom', formatter: (p) => formatPrice(p), minMove: 0.1 } });
  }
  const pick = (attr, key) =>
    document.querySelector(`[${attr}s]`).addEventListener('click', (event) => {
      const b = event.target.closest(`[${attr}]`);
      if (!b) return;
      document.querySelectorAll(`[${attr}]`).forEach((x) => x.classList.toggle('is-on', x === b));
      wh[key] = Number(b.getAttribute(attr));
      whRender();
    });
  pick('data-wh-win', 'win');
  pick('data-wh-min', 'min');
  whConn('okx', 'wait');
  whRender();
  whConnect();
  whTopTraders();
  whWalls();
  whChainInit();
  setInterval(() => !document.hidden && whTopTraders(), 5 * 60_000);
  setInterval(() => !document.hidden && whWalls(), 15_000);
  setInterval(() => {
    whRender();
    whRenderChain();
  }, 15_000);
}



/* ==========================================================================
   Chat de ayuda de la portada: botón flotante abajo a la derecha que abre una
   conversación con preguntas para elegir. Las respuestas son las del FAQ de la
   página (se leen de #faq, así que cambiar el FAQ cambia el chat), más «¿Cómo
   empiezo?» y «Hablar con una persona» (Telegram de Soporte).
   ========================================================================== */
function headsetIcon() {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  const g = svgEl('g', { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  g.append(
    svgEl('path', { d: 'M4 15v-3a8 8 0 0 1 16 0v3' }),
    svgEl('path', { d: 'M4 15h3v5H5.5A1.5 1.5 0 0 1 4 18.5Z', fill: 'currentColor' }),
    svgEl('path', { d: 'M20 15h-3v5h1.5a1.5 1.5 0 0 0 1.5-1.5Z', fill: 'currentColor' }),
    svgEl('path', { d: 'M18.5 20c0 1.2-2.2 2-5.5 2' })
  );
  svg.append(g);
  return svg;
}

function initHelpChat() {
  const faq = [...document.querySelectorAll('#faq .faq details')].map((d) => ({
    q: d.querySelector('summary')?.textContent.trim() || '',
    a: () => [...d.querySelectorAll(':scope > p')].map((p) => p.cloneNode(true)),
  })).filter((t) => t.q);

  const linkBtn = (label, href, { primary = false, external = true, attrs = {} } = {}) => {
    const a = el('a', `hchat__act${primary ? ' is-primary' : ''}`, label);
    a.href = href;
    if (external) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
    return a;
  };
  const START = {
    q: '¿Cómo empiezo?',
    a: () => {
      const ol = el('ol', 'hchat__steps');
      ol.append(
        el('li', '', 'Regístrate en LBANK o BingX con nuestro enlace.'),
        el('li', '', 'Deposita 100 USDT o USDC en tu cuenta del exchange (LBANK o BingX): siguen siendo tuyos.'),
        el('li', '', 'Crea tu cuenta de socio con tu UID y tu email, y se desbloquea todo.')
      );
      return [el('p', '', 'Son 3 pasos:'), ol];
    },
    actions: () => [
      linkBtn('Registrarme en LBANK', LINKS.lbank, { primary: true }),
      linkBtn('Registrarme en BingX', LINKS.bingx, { primary: true }),
      linkBtn('Ya soy socio: entrar', '/acceso/', { external: false }),
    ],
  };
  const HUMAN = {
    q: 'Hablar con una persona',
    a: () => [el('p', '', 'Escríbenos por Telegram y te respondemos lo antes posible.')],
    actions: () => [linkBtn('Abrir Telegram de Soporte', LINKS.contact, { primary: true })],
  };
  const topics = [START, ...faq, HUMAN];

  // Botón flotante
  const fab = el('button', 'hchat-fab');
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Abrir el chat de ayuda');
  fab.setAttribute('aria-expanded', 'false');
  fab.append(headsetIcon());

  // Ventana del chat
  const box = el('section', 'hchat');
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Chat de ayuda de XZ TRADERS');
  const head = el('header', 'hchat__head');
  const avatar = el('span', 'hchat__avatar');
  avatar.append(headsetIcon());
  const who = el('div', 'hchat__who');
  who.append(el('strong', '', 'Soporte XZ TRADERS'), el('span', '', 'Respuestas al momento'));
  const close = el('button', 'hchat__close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Cerrar el chat');
  close.append(icon('i-close'));
  head.append(avatar, who, close);
  const log = el('div', 'hchat__log');
  log.setAttribute('aria-live', 'polite');
  box.append(head, log);

  const scroll = () => (log.scrollTop = log.scrollHeight);
  const bubble = (from, nodes) => {
    const b = el('div', `hchat__msg hchat__msg--${from}`);
    b.append(...nodes);
    log.append(b);
    scroll();
    return b;
  };
  // Preguntas para elegir (todas, o solo «Otra pregunta» y «Hablar con una persona»).
  const choices = (list) => {
    const wrap = el('div', 'hchat__choices');
    for (const t of list) {
      const c = el('button', 'hchat__choice', t.q);
      c.type = 'button';
      c.addEventListener('click', () => ask(t));
      wrap.append(c);
    }
    log.append(wrap);
    scroll();
  };
  const menuChoice = { q: 'Ver otras preguntas' };
  const ask = (t) => {
    log.querySelectorAll('.hchat__choices').forEach((n) => n.remove());
    if (t === menuChoice) {
      bubble('me', [document.createTextNode('Ver otras preguntas')]);
      return reply(() => {
        bubble('bot', [el('p', '', '¿Qué más quieres saber?')]);
        choices(topics);
      });
    }
    bubble('me', [document.createTextNode(t.q)]);
    reply(() => {
      const b = bubble('bot', t.a());
      const acts = t.actions?.();
      if (acts?.length) {
        const row = el('div', 'hchat__acts');
        row.append(...acts);
        b.append(row);
      }
      scroll();
      choices(t === HUMAN ? [menuChoice] : [menuChoice, HUMAN]);
    });
  };
  // «Escribiendo…» un momento antes de cada respuesta.
  const reply = (fn) => {
    const typing = bubble('bot', [el('span', 'hchat__dots', '')]);
    typing.classList.add('is-typing');
    setTimeout(() => {
      typing.remove();
      fn();
    }, 550);
  };

  let started = false;
  const open = () => {
    box.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    fab.classList.add('is-open');
    if (!started) {
      started = true;
      bubble('bot', [el('p', '', '¡Hola! 👋 Soy el asistente de XZ TRADERS.'), el('p', '', 'Elige tu duda y te respondo al momento.')]);
      choices(topics);
      // La primera vez, desde arriba: que se lea el saludo.
      log.style.scrollBehavior = 'auto';
      log.scrollTop = 0;
      log.style.scrollBehavior = '';
    }
    close.focus({ preventScroll: true });
  };
  const shut = () => {
    box.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    fab.classList.remove('is-open');
    fab.focus({ preventScroll: true });
  };
  fab.addEventListener('click', () => (box.hidden ? open() : shut()));
  close.addEventListener('click', shut);
  // Al abrir el acceso de socios desde el chat, el chat se cierra.
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-login]')) shut();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !box.hidden) shut();
  });
  document.body.append(box, fab);
}

// El acceso de socios es ahora una página propia: los enlaces antiguos a /#entrar llevan a /acceso/.
/* Tablas anchas (Ciclo BTC): en pantallas estrechas avisa de
   que se deslizan («Desliza para ver más»), con sombra en el borde que tiene
   más contenido y la primera columna fija. */
function initScrollHints() {
  document.querySelectorAll('.cy-table-wrap').forEach((wrap) => {
    if (wrap.parentElement.classList.contains('scrollx')) return;
    const box = el('div', 'scrollx');
    const hint = el('p', 'scrollx__hint');
    hint.setAttribute('aria-hidden', 'true');
    hint.append(el('span', '', 'Desliza para ver más'), icon('i-arrow'));
    wrap.before(box);
    box.append(hint, wrap);
    const update = () => {
      const max = wrap.scrollWidth - wrap.clientWidth;
      box.classList.toggle('is-scrollable', max > 4);
      box.classList.toggle('can-left', wrap.scrollLeft > 4);
      box.classList.toggle('can-right', wrap.scrollLeft < max - 4);
      if (wrap.scrollLeft > 24) box.classList.add('is-seen');
    };
    wrap.addEventListener('scroll', update, { passive: true });
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(update);
      observer.observe(wrap);
      if (wrap.firstElementChild) observer.observe(wrap.firstElementChild);
    }
    update();
  });
}

/* ==========================================================================
   Registro guiado (/empezar/): bienvenida con lo que consigue, exchange (con
   el enlace de XZ TRADERS), UID, cuenta (email y contraseña) y email enviado.
   Guarda el paso, el exchange, el UID y el email (nunca la contraseña) 7 días
   en este navegador: si se va a crear la cuenta del exchange y vuelve, sigue
   donde lo dejó. Cada paso se cuenta una vez por visita (embudo:*, /api/visita),
   con el exchange elegido; los errores del formulario, por código. Los
   navegadores automáticos no cuentan (como las visitas).
   ========================================================================== */
const SIGNUP_KEY = 'xz_alta';
const SIGNUP_DAYS = 7;
const SIGNUP_UID = { lbank: /^(LBA[0-9A-Z]{3,16}|\d{5,20})$/, bingx: /^\d{5,20}$/ };
// Bandeja de entrada según el dominio del email (botón «Abrir Gmail»).
const INBOXES = [
  [/^(gmail|googlemail)\.com$/, 'Abrir Gmail', 'https://mail.google.com/mail/u/0/#search/xztraders'],
  [/^(outlook|hotmail|live|msn)\.[a-z.]+$/, 'Abrir Outlook', 'https://outlook.live.com/mail/0/'],
  [/^yahoo\.[a-z.]+$/, 'Abrir Yahoo Mail', 'https://mail.yahoo.com/'],
  [/^(icloud|me|mac)\.com$/, 'Abrir iCloud Mail', 'https://www.icloud.com/mail/'],
  [/^proton(mail)?\.(me|com)$/, 'Abrir Proton Mail', 'https://mail.proton.me/'],
];

function trackFunnel(step, { ex = '', code = '' } = {}) {
  try {
    if (navigator.webdriver || !navigator.sendBeacon) return;
    const key = `xz_embudo_${step}${code ? `_${code}` : ''}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    const body = { p: '/empezar/', f: step };
    if (ex) body.x = ex;
    if (code) body.c = code;
    navigator.sendBeacon(API.visita, JSON.stringify(body));
  } catch { /* sin log: es el propio contador del registro guiado */ }
}

function initSignup() {
  const card = document.querySelector('.su-card');
  if (!card) return;
  const steps = [...card.querySelectorAll('[data-su-step]')];
  const result = document.getElementById('su-result');
  const back = card.querySelector('[data-su-back]');
  const count = card.querySelector('[data-su-count]');
  const progress = card.querySelector('[data-su-progress]');
  // Un solo formulario: UID, email y contraseña.
  const uidForm = card.querySelector('[data-su-step="2"]');
  const accForm = uidForm;
  const uidInput = uidForm.elements.uid;
  const uidHint = card.querySelector('[data-su-uidhint]');
  // Embudo (src/handler.js FUNNEL_STEPS): «uid» al llegar al formulario, «datos» con un UID válido.
  const STEP_NAMES = ['bienvenida', 'exchange', 'uid', 'enviado'];
  const track = (step, code = '') => trackFunnel(step, { ex: state.ex, code });
  const LAST = 3;

  // Sin exchange elegido de entrada: lo elige el usuario (o viene en ?ex=).
  let state = { step: 0, ex: '', uid: '', email: '' };
  let resumed = false;
  let savedEx = ''; // el exchange que eligió la otra vez (para el embudo)
  // Recarga (o atrás/adelante) en la misma pestaña: sigue donde estaba. Cada
  // vez que entra por el enlace es una visita nueva: siempre pasa por el
  // exchange (nunca se lo salta); de lo guardado solo se rellenan UID y email.
  const navType = (() => {
    try {
      return performance.getEntriesByType('navigation')[0]?.type || '';
    } catch { // sin log: navegador sin performance: no es un fallo
      return '';
    }
  })();
  const sameTab = (navType === 'reload' || navType === 'back_forward') && Number.isFinite(Number(history.state?.su));
  try {
    const saved = JSON.parse(localStorage.getItem(SIGNUP_KEY));
    if (saved && Date.now() - saved.at < SIGNUP_DAYS * 86_400_000) {
      // Guardado con los 4 pasos de antes (UID y datos separados).
      if (saved.v !== 2) saved.step = [0, 1, 2, 2, 3][saved.step] ?? 0;
      // Vuelve a medias (no al principio ni con la cuenta ya creada).
      resumed = saved.step > 0 && saved.step < 3;
      savedEx = saved.ex === 'lbank' || saved.ex === 'bingx' ? saved.ex : '';
      if (sameTab) state = { ...state, ...saved };
      else state = { ...state, uid: String(saved.uid || ''), email: String(saved.email || ''), step: resumed ? 1 : 0 };
    }
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  const wanted = new URLSearchParams(location.search).get('ex');
  if (wanted === 'lbank' || wanted === 'bingx') state.ex = wanted;
  if (resumed) trackFunnel('vuelve', { ex: savedEx });
  // Llega con el exchange elegido en la portada (?ex=): ya ha elegido.
  else if (state.ex && wanted) track('elige');
  const save = () => {
    try {
      localStorage.setItem(SIGNUP_KEY, JSON.stringify({ v: 2, step: state.step, ex: state.ex, uid: state.uid, email: state.email, joined: state.joined, at: Date.now() }));
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  };
  const exName = () => (state.ex === 'bingx' ? 'BingX' : 'LBANK');

  // Exchange: textos, enlace de registro y formato del UID.
  const setExchange = (ex) => {
    state.ex = ex === 'bingx' || ex === 'lbank' ? ex : '';
    const bingx = state.ex === 'bingx';
    // El aviso y los botones, solo con un exchange elegido.
    card.querySelectorAll('[data-su-ex-need]').forEach((n) => (n.hidden = !state.ex));
    card.querySelectorAll('[data-su-ex]').forEach((b) => {
      const on = b.dataset.suEx === state.ex;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', String(on));
    });
    document.querySelectorAll('[data-su-exname]').forEach((n) => (n.textContent = exName()));
    const join = card.querySelector('[data-su-join]');
    join.href = bingx ? LINKS.bingx : LINKS.lbank;
    setText('[data-su-join-label]', `Crear cuenta en ${exName()}`);
    setText('[data-su-uidlabel]', `Tu UID de ${exName()}`);
    uidInput.placeholder = bingx ? '1234567890' : 'LBA3232332';
    validateUid(false);
    save();
  };

  const clearResult = () => result.replaceChildren();
  const fail = (code) => {
    // Por qué no pudo crear la cuenta (src/handler.js FUNNEL_ERRORS).
    track('error', code || 'otro');
    result.replaceChildren(loginErrorBox(code, state.ex, { support: !['email_invalid', 'password_short', 'password_long', 'invalid_uid', 'email_taken', 'rate_limited'].includes(code) }));
    if (code === 'email_taken') {
      const go = linkButton('Entrar con mi email', '/acceso/', true);
      result.querySelector('.notice > div')?.append(go);
    }
    result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  // Paso visible, barra de progreso y botón atrás. El paso 0 no cuenta.
  const show = (n, { push = true, focus = true } = {}) => {
    state.step = Math.max(0, Math.min(LAST, n));
    if (state.step === 2 && !state.ex) state.step = 1; // sin exchange elegido, aún no hay datos
    steps.forEach((s) => {
      const on = Number(s.dataset.suStep) === state.step;
      s.hidden = !on;
      if (on && !REDUCE_MOTION) {
        s.classList.remove('is-in');
        void s.offsetWidth;
        s.classList.add('is-in');
      }
    });
    card.dataset.step = String(state.step);
    const inFlow = state.step > 0;
    back.hidden = !inFlow || state.step === LAST;
    count.hidden = !inFlow;
    progress.hidden = !inFlow;
    count.textContent = `Paso ${state.step} de ${LAST}`;
    progress.querySelectorAll('li').forEach((li, i) => {
      li.classList.toggle('is-done', i + 1 < state.step || state.step === LAST);
      li.classList.toggle('is-on', i + 1 === state.step);
    });
    clearResult();
    // El aviso de error, encima del botón del paso.
    const submit = steps[state.step].querySelector('button[type="submit"]');
    if (submit) submit.before(result);
    else steps[state.step].after(result);
    if (state.step === LAST) renderSent();
    save();
    track(STEP_NAMES[state.step]);
    if (push) history.pushState({ su: state.step }, '', location.pathname + location.search);
    if (focus) {
      window.scrollTo({ top: 0, behavior: REDUCE_MOTION ? 'auto' : 'smooth' });
      steps[state.step].querySelector('.su-title')?.focus({ preventScroll: true });
    }
  };
  window.addEventListener('popstate', (e) => {
    const n = Number(e.state?.su);
    show(Number.isFinite(n) ? n : 0, { push: false });
  });

  card.querySelectorAll('[data-su-next]').forEach((b) =>
    b.addEventListener('click', () => {
      if (state.step === 1 && !state.joined) track('ya-tengo');
      show(state.step + 1);
    })
  );
  back.addEventListener('click', () => (history.state?.su > 0 ? history.back() : show(state.step - 1)));
  card.querySelector('.su-ex').addEventListener('click', (e) => {
    const b = e.target.closest('[data-su-ex]');
    if (!b) return;
    setExchange(b.dataset.suEx);
    track('elige'); // una vez por visita: el primer exchange que elige
  });
  // Al abrir el enlace del exchange, «Ya tengo mi cuenta» pasa a ser el botón principal.
  card.querySelector('[data-su-join]').addEventListener('click', () => {
    state.joined = true;
    card.classList.add('is-joined');
    track('enlace');
    save();
  });

  // UID: limpio (sin espacios, en mayúsculas) y comprobado mientras escribe.
  const UID_WHERE = 'En la app: tu perfil → UID';
  function validateUid(strict) {
    const uid = uidInput.value.replace(/\s+/g, '').toUpperCase();
    if (uidInput.value !== uid) uidInput.value = uid;
    const ok = (SIGNUP_UID[state.ex] || SIGNUP_UID.lbank).test(uid);
    if (ok && state.step === 2) track('datos');
    uidHint.classList.toggle('is-ok', ok);
    uidHint.textContent = ok
      ? '✓ Formato correcto'
      : strict
        ? uid
          ? state.ex === 'bingx'
            ? 'El UID de BingX son solo números.'
            : 'El UID de LBANK empieza por LBA, p. ej. LBA3232332.'
          : 'Pega aquí tu UID para seguir.'
        : UID_WHERE;
    uidHint.classList.toggle('is-bad', !ok && strict);
    return ok ? uid : null;
  }
  uidInput.addEventListener('input', () => validateUid(false));
  uidInput.addEventListener('blur', () => uidInput.value && validateUid(true));
  const paste = card.querySelector('[data-su-paste]');
  if (navigator.clipboard?.readText) {
    paste.hidden = false;
    paste.addEventListener('click', async () => {
      try {
        uidInput.value = (await navigator.clipboard.readText()).slice(0, 40);
        validateUid(true);
      } catch { // sin log: el navegador no deja pegar: la persona lo escribe
        uidInput.focus();
      }
    });
  }
  // Contraseña: ver u ocultar y la pista de 8 caracteres.
  const pw = accForm.elements.password;
  const pwHint = card.querySelector('[data-su-pwhint]');
  pw.addEventListener('input', () => {
    const ok = pw.value.length >= 8;
    pwHint.classList.toggle('is-ok', ok);
    pwHint.textContent = ok ? '✓ Contraseña válida' : pw.value ? `Mínimo 8 caracteres (llevas ${pw.value.length})` : '';
  });
  card.querySelector('[data-su-eye]').addEventListener('click', (e) => {
    const b = e.currentTarget;
    const showing = pw.type === 'text';
    pw.type = showing ? 'password' : 'text';
    b.setAttribute('aria-pressed', String(!showing));
    b.setAttribute('aria-label', showing ? 'Mostrar contraseña' : 'Ocultar contraseña');
    b.querySelector('use')?.setAttribute('href', showing ? '#i-eye' : '#i-eye-off');
  });

  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  accForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    track('intento');
    const uid = validateUid(true);
    if (!uid) return track('error', 'invalid_uid'), uidInput.focus();
    state.uid = uid;
    const email = accForm.elements.email.value.trim().toLowerCase();
    accForm.elements.email.value = email;
    if (!EMAIL.test(email)) return fail('email_invalid'), accForm.elements.email.focus();
    if (pw.value.length < 8) return fail('password_short'), pw.focus();
    const submit = accForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    accForm.classList.add('is-loading');
    clearResult();
    const data = await accountPost(API.registro, { email, password: pw.value, uid: state.uid, exchange: state.ex });
    submit.disabled = false;
    accForm.classList.remove('is-loading');
    if (!data.ok) {
      if (data.code === 'invalid_uid') {
        uidInput.focus();
        return fail('invalid_uid');
      }
      return fail(data.code);
    }
    state.email = email;
    pw.value = '';
    show(LAST);
  });

  // Email enviado: botón a su bandeja, reenviar (una vez por minuto) y cambiar el email.
  function renderSent() {
    setText('[data-su-email]', state.email || 'tu email');
    const domain = (state.email.split('@')[1] || '').toLowerCase();
    const inbox = INBOXES.find(([re]) => re.test(domain));
    const a = card.querySelector('[data-su-inbox]');
    a.hidden = !inbox;
    if (inbox) {
      a.href = inbox[2];
      setText('[data-su-inbox-label]', inbox[1]);
    }
  }
  const resend = card.querySelector('[data-su-resend]');
  resend.addEventListener('click', async () => {
    if (!state.email) return show(2);
    resend.disabled = true;
    const data = await accountPost(API.reenviar, { email: state.email });
    if (!data.ok) {
      resend.disabled = false;
      return fail(data.code);
    }
    resend.textContent = 'Enviado ✓';
    setTimeout(() => {
      resend.disabled = false;
      resend.textContent = 'Reenviar';
    }, 60_000);
  });
  card.querySelector('[data-su-edit]').addEventListener('click', () => {
    accForm.elements.email.value = state.email;
    show(2);
  });

  // Arranque: el exchange guardado (o el del enlace ?ex=) y el paso donde lo dejó.
  uidInput.value = state.uid || '';
  accForm.elements.email.value = state.email || '';
  if (state.joined) card.classList.add('is-joined');
  setExchange(state.ex);
  const start = wanted && state.step === 0 ? 1 : state.step;
  history.replaceState({ su: start }, '', location.pathname + location.search);
  show(start, { push: false, focus: false });
}

if (PAGE === 'inicio' && location.hash === '#entrar') window.location.replace('/acceso/');
initScrollHints();

const GATED = applyDepositGate(PAGE);
initStepBanner(GATED);
if (PAGE === 'panel') {
  initDashboard();
} else if (PAGE === 'indicadores') initIndicatorsPage();
else if (PAGE === 'cashback' && !GATED) initCashbackPage();
else if (PAGE === 'exchanges') initExchangesPage();
else {
  initSessionNav();
  initLogin();
  if (PAGE === 'empezar') initSignup();
  if (PAGE === 'inicio') {
    initHelpChat();
    initCashbackCalc();
  }
  if (PAGE === 'liquidaciones' && !GATED) {
    initHeatmap();
    initLiquidations();
  }
  if (PAGE === 'academia' && !GATED) initAcademia();
  if (PAGE === 'ranking') initRanking();
  if (PAGE === 'beneficios') initBonos();
  if (PAGE === 'notificaciones' && !GATED) initSignalsBot();
  if (PAGE === 'perfil') initProfile();
  if ((PAGE === 'tradingview' || PAGE === 'intradia') && !GATED) initTradingView();
  if (PAGE === 'calendario' && !GATED) initCalendar();
  if (PAGE === 'noticias' && !GATED) initNews();
  if (PAGE === 'estrategia' && !GATED) initStrategy();
  if (PAGE === 'ciclo' && !GATED) initCycle();
  if (PAGE === 'volumen' && !GATED) initVolumeProfile();
  if (PAGE === 'fibonacci' && !GATED) initFibonacci();
  if (PAGE === 'ema' && !GATED) initEma();
  if (PAGE === 'ballenas' && !GATED) initWhales();
}
if (PAGE === 'baja') initBaja();
hideMasterLinks();
initInstall();
initScrollIn();
initLoadingShine();
initVisit();
initPrerender();
initEnter();
initYear();
initVipDate();
