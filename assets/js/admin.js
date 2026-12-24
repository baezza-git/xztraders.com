/* ==========================================================================
   Administración (/socios/admin/): solicitudes de cashback (aprobar o
   rechazar), estado de las actualizaciones del torneo, botones
   para actualizar o cerrar, ganadores con UID completos para pagar e imágenes
   para redes (historia y post) dibujadas en un canvas, como las que generaba
   torneos-lbank. Se entra con el email y la contraseña de la cuenta master
   (POST /api/admin/login); la sesión (8 horas) se guarda solo en esta pestaña.
   ========================================================================== */

(() => {
  const API = 'https://xztraders-socios.netlify.app/api/admin/torneo';
  const LOGIN_API = 'https://xztraders-socios.netlify.app/api/admin/login';
  const KEY = 'xz_admin_sesion';
  try {
    sessionStorage.removeItem('xz_admin_key'); // la clave de antes ya no vale
  } catch {}
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const store = {
    get: () => {
      try {
        return sessionStorage.getItem(KEY) || '';
      } catch {
        return '';
      }
    },
    set: (v) => {
      try {
        if (v) sessionStorage.setItem(KEY, v);
        else sessionStorage.removeItem(KEY);
      } catch {}
    },
  };

  const nf = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
  const nf1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
  const num = (n) => nf.format(n || 0);
  // 1.284.550 → "1,28 M" · 98.420 → "98,4 K"
  const compact = (n) => (n >= 1e6 ? `${nf2.format(n / 1e6)} M` : n >= 1e4 ? `${nf1.format(n / 1e3)} K` : nf.format(n));
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  // "19 – 25 oct 2026"
  const range = (w) => {
    const [y1, m1, d1] = w.inicio.split('-').map(Number);
    const [y2, m2, d2] = w.fin.split('-').map(Number);
    return `${d1}${m1 === m2 ? '' : ` ${MONTHS[m1 - 1]}`} – ${d2} ${MONTHS[m2 - 1]} ${y2 || y1}`;
  };
  const weekNo = (w) => Number(String(w.id).split('-S')[1]);
  const when = (ms) => new Date(ms).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  let data = null;
  let poll = null;

  async function api(method = 'GET', body) {
    const res = await fetch(API, {
      method,
      headers: { Authorization: `Bearer ${store.get()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }

  const ERRORS = {
    bad_credentials: 'Email o contraseña incorrectos.',
    no_session: 'La sesión ha caducado. Vuelve a entrar.',
    rate_limited: 'Demasiados intentos. Espera 15 minutos.',
    admin_not_configured: 'Falta SESSION_SECRET en Netlify.',
    unavailable: 'El servidor no responde. Inténtalo en un minuto.',
  };

  async function load() {
    const { json } = await api().catch(() => ({ json: { code: 'unavailable' } }));
    if (!json.ok) {
      if (json.code === 'no_session') store.set('');
      showLogin(ERRORS[json.code] || 'No se ha podido cargar. Inténtalo de nuevo.');
      return false;
    }
    data = json;
    $('[data-adm-login]').hidden = true;
    $('[data-adm-content]').hidden = false;
    renderState();
    renderPayments();
    renderSelect();
    loadCashback();
    showTab(location.hash.slice(1), false);
    return true;
  }

  // ---------- Menú a la izquierda: una sección cada vez ----------

  const panes = () => [...document.querySelectorAll('.adm-panes > section.dash-sec[id]')];
  function showTab(id, scroll = true) {
    const all = panes();
    const pane = all.find((p) => p.id === id) || all[0];
    all.forEach((p) => (p.hidden = p !== pane));
    document.querySelectorAll('[data-adm-tab]').forEach((a) => {
      if (a.getAttribute('href') === `#${pane.id}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (scroll) document.querySelector('.adm-layout')?.scrollIntoView({ block: 'start' });
  }
  // Los enlaces internos (#pagos-volumen…) también cambian de sección.
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));

  // Sesión caducada (8 horas) a mitad de uso: otra vez al acceso.
  function expired(json) {
    if (json?.code !== 'no_session') return false;
    store.set('');
    clearInterval(poll);
    showLogin(ERRORS.no_session);
    return true;
  }

  function showLogin(message) {
    $('[data-adm-login]').hidden = false;
    $('[data-adm-content]').hidden = true;
    const box = $('[data-adm-error]');
    box.textContent = message || '';
    box.hidden = !message;
  }

  // ---------- Estado ----------

  function renderState() {
    const s = data.state || {};
    const running = s.running && Date.now() - s.running < 15 * 60_000;
    const chip = $('[data-adm-result]');
    chip.textContent = running ? 'En marcha…' : s.lastResult === 'error' ? 'Error en la última' : s.lastRun ? 'Todo bien' : 'Sin ejecuciones aún';
    chip.className = `chip${!running && s.lastResult === 'ok' ? ' chip--ok' : ''}${s.lastResult === 'error' && !running ? ' chip--error' : ''}`;
    $('[data-adm-last]').textContent = s.lastRun
      ? `Última actualización: ${when(s.lastRun)}${s.lastAction && s.lastAction !== 'auto' ? ` (a mano: ${s.lastAction === 'close' ? 'cerrar' : 'actualizar'})` : ''}.`
      : 'Todavía no se ha ejecutado ninguna actualización desde la web de socios.';
    $('[data-adm-log]').replaceChildren(...(s.log || []).map((line) => el('li', '', line)));
  }

  async function run(action) {
    const msg = $('[data-adm-run-msg]');
    const force = $('[data-adm-force]').checked;
    if (action === 'close' && !confirm(`¿Cerrar la semana anterior${force ? ' forzando' : ''}? Sus ganadores pasan a ser definitivos.`)) return;
    const { status, json } = await api('POST', { action, force }).catch(() => ({ json: {} }));
    msg.hidden = false;
    if (status !== 202) {
      msg.textContent = ERRORS[json.code] || 'No se ha podido lanzar. Inténtalo de nuevo.';
      return;
    }
    msg.textContent = 'En marcha. Tarda unos minutos (LBANK deja pocas consultas por segundo y hay una por invitado). Esta página se actualiza sola.';
    clearInterval(poll);
    const started = Date.now();
    poll = setInterval(async () => {
      await load();
      const s = data?.state || {};
      if ((s.lastRun && s.lastRun >= started - 60_000 && !s.running) || Date.now() - started > 15 * 60_000) {
        clearInterval(poll);
        msg.textContent = s.lastResult === 'error' ? 'Terminado con error: mira el registro de arriba.' : 'Terminado.';
      }
    }, 30_000);
  }

  // ---------- Pagos: volumen, torneo y racha ----------

  // La lista de pagos (con la casilla Pagado) empieza en esta semana: las anteriores se pagaron a mano.
  const PAYOUTS_FROM = '2026-S47';
  const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const monthLabel = (id) => `${MONTH_NAMES[Number(id.slice(5)) - 1]} ${id.slice(0, 4)}`;
  const isPaid = (clave) => (data.pagados || []).includes(clave);

  function copyButton(label, text) {
    const button = el('button', 'btn btn--line btn--sm', label);
    button.type = 'button';
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text());
        button.textContent = '¡Copiado!';
      } catch {
        button.textContent = 'No se pudo copiar';
      }
      setTimeout(() => (button.textContent = label), 1800);
    });
    return button;
  }

  // Marca un pago y vuelve a pintar todo (el resumen y su apartado).
  async function setPaid(clave, done, check) {
    check.disabled = true;
    const { status } = await api('POST', { action: 'paid', clave, pagado: done }).catch(() => ({}));
    check.disabled = false;
    if (status !== 200) {
      check.checked = !done;
      alert('No se ha podido guardar. Inténtalo de nuevo.');
      return;
    }
    const set = new Set(data.pagados || []);
    if (done) set.add(clave);
    else set.delete(clave);
    data.pagados = [...set];
    renderPayments();
  }

  // Lista de pagos: [{ clave, uid, detalle, importe }]. payable: con casilla Pagado.
  function payCard(title, items, { payable = true, note = '' } = {}) {
    const card = el('article', 'adm-card adm-week');
    const total = items.reduce((a, it) => a + it.importe, 0);
    const pending = payable ? items.filter((it) => !isPaid(it.clave)).reduce((a, it) => a + it.importe, 0) : total;
    const head = el('div', 'adm-week__head');
    head.append(el('strong', '', title), el('span', `chip${payable && !pending && total ? ' chip--ok' : ''}`, !items.length ? 'Nada' : payable ? (pending ? `Faltan ${num(pending)} de ${num(total)} USDT` : `Pagado: ${num(total)} USDT`) : `${num(total)} USDT`));
    card.append(head);
    if (note) card.append(el('p', 'adm-note', note));
    if (!items.length) return card;
    const list = el('ol', 'adm-winners adm-pays');
    items.forEach((it, i) => {
      const done = payable && isPaid(it.clave);
      const li = el('li', done ? 'is-paid' : '');
      if (payable) {
        const check = el('input');
        check.type = 'checkbox';
        check.checked = done;
        check.setAttribute('aria-label', `Pagado: ${it.uid}`);
        check.addEventListener('change', () => setPaid(it.clave, check.checked, check));
        const label = el('label', 'adm-pays__check');
        label.append(check, el('span', '', 'Pagado'));
        li.append(label);
      } else li.append(el('span', 'adm-winners__pos', `${i + 1}.º`));
      li.append(el('code', 'adm-winners__uid', it.uid), el('span', 'adm-winners__vol', it.detalle), el('strong', 'adm-winners__prize', `${num(it.importe)} USDT`));
      list.append(li);
    });
    card.append(list);
    const unpaid = items.filter((it) => !payable || !isPaid(it.clave));
    if (unpaid.length) card.append(copyButton(payable ? 'Copiar los pendientes' : 'Copiar la lista', () => unpaid.map((it) => `${it.uid} · ${num(it.importe)} USDT · ${it.detalle}`).join('\n')));
    return card;
  }

  // Rellena un <select> conservando la opción elegida si sigue existiendo.
  function fillSelect(select, options, fallback) {
    const keep = select.value && options.some((o) => o.value === select.value) ? select.value : fallback;
    select.replaceChildren(
      ...options.map((o) => {
        const opt = el('option', '', o.label);
        opt.value = o.value;
        return opt;
      })
    );
    select.value = keep;
    select.onchange = renderPayments;
    return keep;
  }

  // Pagos de cada tipo (para el resumen y los apartados).
  function volumeItems(m) {
    return (m?.ganadores || []).map((g) => ({ clave: `mes:${m.mes}:${g.uid}`, uid: g.uid, detalle: `${g.objetivo} · ${num(g.volumen)} USDT en el mes`, importe: g.premio }));
  }
  function tourItems(w) {
    return (w?.ganadores || []).filter((g) => g.completo).map((g) => ({ clave: `torneo:${w.id}:${g.uid}`, uid: g.uid, detalle: `${g.puesto}.º · ${num(g.volumen)} USDT`, importe: g.premio }));
  }
  function rachaItems(id, w) {
    return (w?.ganadores || []).map((g, i) => ({ clave: `reto:${id}:${g.uid}`, uid: g.uid, detalle: `${i + 1}.º en volumen · ${num(g.volumen)} USDT en la semana`, importe: data.reto.premio }));
  }
  const pendingOf = (items) => items.filter((it) => !isPaid(it.clave)).reduce((a, it) => a + it.importe, 0);

  function renderPayments() {
    renderSummary();
    renderVolume();
    renderTour();
    renderRacha();
  }

  // Arriba: lo que falta por pagar de cada tipo.
  function renderSummary() {
    const vol = (data.meses || []).filter((m) => m.ganadores).reduce((a, m) => a + pendingOf(volumeItems(m)), 0);
    const tour = data.weeks.filter((w) => w.estado === 'finalizada' && w.id >= PAYOUTS_FROM).reduce((a, w) => a + pendingOf(tourItems(w)), 0);
    const racha = Object.entries(data.reto?.semanas || {}).reduce((a, [id, w]) => a + pendingOf(rachaItems(id, w)), 0);
    const card = (href, title, amount) => {
      const a = el('a', `adm-sum__item${amount ? '' : ' is-done'}`);
      a.href = href;
      a.append(el('span', '', title), el('strong', '', amount ? `${num(amount)} USDT` : 'Todo pagado'));
      return a;
    };
    $('[data-adm-sum]').replaceChildren(card('#pagos-volumen', 'Por volumen', vol), card('#pagos-torneo', 'Torneo', tour), card('#pagos-racha', 'Racha 7 días', racha));
  }

  // 1. Por volumen: un mes.
  function renderVolume() {
    const meses = data.meses || [];
    const box = $('[data-adm-vol]');
    if (!meses.length) return box.replaceChildren(el('p', 'adm-note', 'Aún no hay meses.'));
    const firstDone = meses.find((m) => m.ganadores) || meses[0];
    const id = fillSelect($('[data-adm-vol-select]'), meses.map((m) => ({ value: m.mes, label: `${monthLabel(m.mes)}${m.enCurso ? ' (en curso)' : m.ganadores ? '' : ' (sin calcular)'}` })), firstDone.mes);
    const m = meses.find((x) => x.mes === id);
    const items = volumeItems(m);
    $('[data-adm-vol-chip]').textContent = m.ganadores ? (pendingOf(items) ? `Faltan ${num(pendingOf(items))} USDT` : 'Pagado') : '';
    const next = MONTH_NAMES[Number(m.mes.slice(5)) % 12];
    const note = m.enCurso
      ? `El mes está en curso: se calcula cuando LBANK publique su último día y se paga a principios de ${next}.`
      : !m.ganadores
        ? 'Aún sin calcular: se calcula con la actualización diaria en cuanto LBANK publica el último día del mes.'
        : `${items.length} socios con premio. Se paga a principios de ${next}.`;
    box.replaceChildren(payCard(`Premio por operar de ${monthLabel(m.mes)}`, items, { note }));
  }

  // 2. Torneo: una semana, con la clasificación completa desplegable.
  function renderTour() {
    const weeks = data.weeks.filter((w) => !w.prueba);
    const box = $('[data-adm-tour]');
    if (!weeks.length) return box.replaceChildren(el('p', 'adm-note', 'Aún no hay semanas.'));
    const firstClosed = weeks.find((w) => w.estado === 'finalizada') || weeks[0];
    const id = fillSelect($('[data-adm-tour-select]'), weeks.map((w) => ({ value: w.id, label: `Semana ${weekNo(w)} · ${range(w)}${w.estado === 'finalizada' ? '' : ' (en curso)'}` })), firstClosed.id);
    const w = weeks.find((x) => x.id === id);
    const items = tourItems(w);
    const live = w.estado !== 'finalizada';
    const old = w.id < PAYOUTS_FROM;
    $('[data-adm-tour-chip]').textContent = live ? 'En curso' : old ? 'Pagada a mano' : pendingOf(items) ? `Faltan ${num(pendingOf(items))} USDT` : 'Pagado';
    const note = live
      ? 'Semana en curso: estos irían a premio si acabara ahora. Se cierra y se paga el lunes a las 9:00.'
      : !w.clasificacion
        ? 'Semana de la web antigua: solo hay UID ocultos. Pulsa «Actualizar ahora» en Estado para recuperarlos de LBANK.'
        : old
          ? 'Semana anterior a la lista de pagos: ya se pagó a mano.'
          : '';
    const card = payCard(`Semana ${weekNo(w)} · ${range(w)}`, live || !w.clasificacion ? (w.ganadores || []).map((g) => ({ clave: '', uid: g.uid, detalle: `${g.puesto}.º · ${num(g.volumen)} USDT`, importe: g.premio })) : items, { payable: !live && !old && !!w.clasificacion, note });
    if (w.clasificacion) {
      const all = el('details', 'adm-full');
      all.append(el('summary', '', `Clasificación completa con UID (${w.clasificacion.length})`));
      const list = el('ol', 'adm-winners adm-winners--all');
      for (const p of w.clasificacion) {
        const li = el('li');
        li.append(el('span', 'adm-winners__pos', `${p.puesto}.º`), el('code', 'adm-winners__uid', p.uid), el('span', 'adm-winners__vol', `${num(p.volumen)} USDT`), el('strong', 'adm-winners__prize', p.premio ? `${num(p.premio)} USDT` : '—'));
        list.append(li);
      }
      all.append(list, copyButton('Copiar la clasificación', () => w.clasificacion.map((p) => `${p.puesto}.º ${p.uid} · ${num(p.volumen)} USDT${p.premio ? ` · premio ${num(p.premio)} USDT` : ''}`).join('\n')));
      card.append(all);
    }
    box.replaceChildren(card);
  }

  // 3. Racha 7 días: una semana cerrada.
  function renderRacha() {
    const r = data.reto;
    const box = $('[data-adm-racha]');
    const weeks = Object.entries(r?.semanas || {}).sort(([a], [b]) => b.localeCompare(a));
    if (!weeks.length) {
      $('[data-adm-racha-select]').replaceChildren();
      $('[data-adm-racha-chip]').textContent = '';
      return box.replaceChildren(el('p', 'adm-note', `Aún no hay semanas cerradas (empieza en la semana ${Number(r.desde.split('-S')[1])}). Los ganadores salen con el cierre del lunes a las 9:00.`));
    }
    const id = fillSelect($('[data-adm-racha-select]'), weeks.map(([wid, w]) => ({ value: wid, label: `Semana ${Number(wid.split('-S')[1])} · ${w.completaron} la completaron` })), weeks[0][0]);
    const w = r.semanas[id];
    const items = rachaItems(id, w);
    $('[data-adm-racha-chip]').textContent = pendingOf(items) ? `Faltan ${num(pendingOf(items))} USDT` : items.length ? 'Pagado' : '';
    const note = w.completaron > w.ganadores.length ? `${w.completaron} la completaron: cobran los ${w.ganadores.length} con más volumen.` : `${w.completaron} la completaron.`;
    box.replaceChildren(payCard(`Semana ${Number(id.split('-S')[1])}`, items, { note }));
  }

  // ---------- Imágenes para redes ----------

  const C = { amarillo: '#f9dc4a', crema: '#ebd7a6', superficie: '#0e0e10', superficie2: '#16161a', borde: '#26262c', bordeSuave: '#1c1c21', texto2: '#b9b9c0', texto3: '#7d7d86' };
  const TIT = 'XZJost, Futura, sans-serif';
  const BODY = 'XZInter, system-ui, sans-serif';
  let assets = null;

  async function loadAssets() {
    if (assets) return assets;
    const fonts = [
      new FontFace('XZJost', 'url(/assets/torneo/jost-latin.woff2)', { weight: '300 900' }),
      new FontFace('XZInter', 'url(/assets/torneo/inter-latin.woff2)', { weight: '300 900' }),
    ];
    await Promise.all(fonts.map((f) => f.load().then((ff) => document.fonts.add(ff)).catch(() => {})));
    const img = (src) =>
      new Promise((ok) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => ok(null);
        i.src = src;
      });
    const [logo, crown] = await Promise.all([img('/assets/torneo/xz-logo.png'), img('/assets/torneo/corona-dorada.png')]);
    assets = { logo, crown };
    return assets;
  }

  function font(ctx, weight, size, family, spacing = 0) {
    ctx.font = `${weight} ${size}px ${family}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  }

  function rounded(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else {
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  function glow(ctx, cx, cy, rx, ry, color, stop, W, H) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx / ry, 1);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ry);
    g.addColorStop(0, color);
    g.addColorStop(stop, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-W, -H, 2 * W, 2 * H);
    ctx.restore();
  }

  function wrap(ctx, text, max) {
    const words = text.split(' ');
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > max && line) {
        lines.push(line);
        line = w;
      } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  function medal(ctx, cx, cy, d, n) {
    const r = d / 2;
    const colors = { 1: ['#fff6d0', '#f9dc4a', '#b8892d', '#2a1d00'], 2: ['#ffffff', '#d9dde3', '#8d939c', '#1b1e22'], 3: ['#ffe6cf', '#d49a6a', '#8a5530', '#2a1406'] }[n];
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (colors) {
      const g = ctx.createRadialGradient(cx - 0.3 * d, cy - 0.4 * d, 0, cx - 0.3 * d, cy - 0.4 * d, d * 0.96);
      g.addColorStop(0, colors[0]);
      g.addColorStop(0.45, colors[1]);
      g.addColorStop(1, colors[2]);
      ctx.fillStyle = g;
      if (n === 1) {
        ctx.shadowColor = 'rgba(249, 220, 74, 0.35)';
        ctx.shadowBlur = 18;
      }
      ctx.fill();
    } else {
      ctx.fillStyle = C.superficie2;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = C.borde;
      ctx.stroke();
    }
    ctx.restore();
    font(ctx, 700, Math.round(d * 0.47), TIT);
    ctx.fillStyle = colors ? colors[3] : '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), cx, cy + 2);
  }

  // Historia (1080×1920) o post (1080×1350) de una semana, como compartir.html de torneos-lbank.
  function drawImage(canvas, week, cfg, format) {
    const post = format === 'post';
    const W = 1080;
    const H = post ? 1350 : 1920;
    const pad = post ? { t: 52, x: 64, b: 48 } : { t: 72, x: 72, b: 64 };
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    glow(ctx, W / 2, H * 0.22, W * 0.7, H * 0.3, 'rgba(249, 220, 74, 0.16)', 0.7, W, H);
    glow(ctx, W / 2, H, W * 0.6, H * 0.3, 'rgba(201, 167, 106, 0.12)', 0.7, W, H);

    const finished = week.estado === 'finalizada';
    const prizes = week.premios || cfg.premios || [];
    const ranked = week.participantes.filter((p) => p.puesto);

    // Arriba: marca y semana.
    let y = pad.t;
    const rowH = 50;
    if (assets.logo) {
      const lh = 46;
      ctx.drawImage(assets.logo, pad.x, y + (rowH - lh) / 2, (lh * assets.logo.width) / assets.logo.height, lh);
    }
    font(ctx, 800, 38, TIT, 3);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('XZ TRADERS', pad.x + (assets.logo ? (46 * assets.logo.width) / assets.logo.height + 14 : 0), y + rowH / 2 + 2);
    font(ctx, 600, 22, BODY, 0.9);
    const label = `Semana ${weekNo(week)} · ${range(week)}`.toUpperCase();
    const lw = ctx.measureText(label).width + 46;
    rounded(ctx, W - pad.x - lw, y, lw, rowH, rowH / 2);
    ctx.fillStyle = 'rgba(249, 220, 74, 0.08)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(249, 220, 74, 0.35)';
    ctx.stroke();
    ctx.fillStyle = C.amarillo;
    ctx.textAlign = 'center';
    ctx.fillText(label, W - pad.x - lw / 2, y + rowH / 2 + 1);
    y += rowH + (post ? 30 : 44);

    // Título.
    if (!post && assets.crown) {
      const cw = 120;
      const chh = (cw * assets.crown.height) / assets.crown.width;
      ctx.drawImage(assets.crown, W / 2 - cw / 2, y, cw, chh);
      y += chh + 8;
    }
    const hs = post ? 72 : 78;
    const [a, b] = finished ? ['Ganadores', ' de la semana'] : ['Clasificación', ' provisional'];
    font(ctx, 700, hs, TIT);
    const wa = ctx.measureText(a).width;
    const wb = ctx.measureText(b).width;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const x0 = W / 2 - (wa + wb) / 2;
    ctx.fillStyle = C.amarillo;
    ctx.fillText(a, x0, y + hs * 0.9);
    ctx.fillStyle = '#fff';
    ctx.fillText(b, x0 + wa, y + hs * 0.9);
    y += hs * 1.1 + 14;
    const ss = post ? 28 : 30;
    font(ctx, 400, ss, BODY);
    ctx.fillStyle = C.texto2;
    ctx.textAlign = 'center';
    const pot = prizes.reduce((s, p) => s + (Number(p) || 0), 0);
    const sub = finished
      ? `${num(pot)} ${week.moneda || 'USDT'} en premios para los ${prizes.length} traders con más volumen de futuros en LBank`
      : 'Aún estás a tiempo: la semana termina el domingo a las 23:59 (UTC+8)';
    for (const line of wrap(ctx, sub, 860)) {
      y += ss * 1.45;
      ctx.fillText(line, W / 2, y - ss * 0.35);
    }

    // Premiados (como mínimo los 3 primeros), en filas grandes.
    y += post ? 30 : 36;
    const nTop = Math.max(3, prizes.length);
    const gap = post ? 12 : 16;
    for (const p of ranked.filter((t) => t.puesto <= nTop)) {
      const small = p.puesto > 3;
      const padY = small ? 16 : post ? 18 : 24;
      const padX = post ? 30 : 34;
      const md = small ? 66 : 84;
      const us = small ? 38 : post ? 42 : 46;
      const vs = small ? 22 : 26;
      const ps = small ? 42 : 52;
      const blockH = us * 1.1 + 4 + vs * 1.3;
      const h = Math.max(md, blockH, ps + 6 + 26) + 2 * padY;
      const x = pad.x;
      const w = W - 2 * pad.x;
      rounded(ctx, x, y, w, h, 28);
      if (p.puesto === 1) {
        const g = ctx.createLinearGradient(x, y, x + w, y + h * 0.3);
        g.addColorStop(0, 'rgba(249, 220, 74, 0.22)');
        g.addColorStop(0.7, C.superficie);
        ctx.fillStyle = g;
      } else ctx.fillStyle = C.superficie;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = p.puesto === 1 ? 'rgba(249, 220, 74, 0.5)' : C.bordeSuave;
      ctx.stroke();
      const cy = y + h / 2;
      medal(ctx, x + padX + 48, cy, md, p.puesto);
      const tx = x + padX + 96 + 28;
      const top = cy - blockH / 2;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      font(ctx, 600, 22, BODY, 1.8);
      ctx.fillStyle = C.texto3;
      ctx.fillText('UID', tx, top + us * 0.88);
      const pw = ctx.measureText('UID').width + 12;
      font(ctx, 600, us, TIT);
      ctx.fillStyle = '#fff';
      ctx.fillText(p.uid, tx + pw, top + us * 0.88);
      font(ctx, 400, vs, BODY);
      ctx.fillStyle = C.texto2;
      ctx.fillText(`${num(p.volumen)} USDT de volumen de futuros`, tx, top + us * 1.1 + 4 + vs);
      if (p.premio > 0) {
        const rx = x + w - padX;
        const ptop = cy - (ps + 6 + 22) / 2;
        ctx.textAlign = 'right';
        font(ctx, 700, ps, TIT);
        ctx.fillStyle = C.amarillo;
        ctx.fillText(num(p.premio), rx, ptop + ps * 0.85);
        font(ctx, 500, 22, BODY, 1.8);
        ctx.fillStyle = C.texto2;
        ctx.fillText(week.moneda || 'USDT', rx, ptop + ps + 6 + 20);
      }
      y += h + gap;
    }
    y -= gap;

    // Abajo: botón y pie (se calculan primero para saber cuánto sitio queda).
    font(ctx, 400, 22, BODY);
    const foot = wrap(ctx, 'Torneo de XZ Traders · Solo cuenta el volumen de futuros en LBank · Opera con responsabilidad', W - 2 * pad.x);
    const footH = foot.length * 33;
    const cs = post ? 32 : 36;
    const ctaH = cs * 1.25 + (post ? 44 : 56);
    const bottom = H - pad.b - footH - 20 - ctaH;

    // Resto de puestos (hasta el 20.º), en dos columnas, los que quepan.
    const visible = cfg.puestos_visibles || 20;
    const rest = ranked.filter((t) => t.puesto > nTop && t.puesto <= visible);
    y += post ? 24 : 34;
    const labelY = y;
    y += 32 + (post ? 10 : 14);
    const rh = 70;
    const fitRows = Math.max(0, Math.floor((bottom - 24 - y + 10) / (rh + 10)));
    const items = rest.slice(0, fitRows * 2);
    const rows = Math.ceil(items.length / 2);
    const colW = (W - 2 * pad.x - 14) / 2;
    items.forEach((t, i) => {
      const col = i < rows ? 0 : 1;
      const row = col ? i - rows : i;
      const x = pad.x + col * (colW + 14);
      const ry = y + row * (rh + 10);
      rounded(ctx, x, ry, colW, rh, 16);
      ctx.fillStyle = C.superficie;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = C.bordeSuave;
      ctx.stroke();
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      font(ctx, 700, 28, TIT);
      ctx.fillStyle = C.texto2;
      ctx.fillText(String(t.puesto), x + 22, ry + rh / 2 + 1);
      font(ctx, 600, 30, TIT);
      ctx.fillStyle = '#fff';
      ctx.fillText(t.uid, x + 22 + 66, ry + rh / 2 + 1);
      font(ctx, 400, 22, BODY);
      ctx.fillStyle = C.texto3;
      ctx.textAlign = 'right';
      ctx.fillText(compact(t.volumen), x + colW - 22, ry + rh / 2 + 1);
    });
    const caption = items.length
      ? `Puestos ${items[0].puesto} – ${items[items.length - 1].puesto} · volumen de futuros (USDT)`
      : ranked.length > nTop
        ? 'Clasificación completa en el área de socios'
        : '';
    if (caption) {
      font(ctx, 400, 24, BODY, 2.4);
      ctx.fillStyle = C.texto3;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(caption.toUpperCase(), W / 2, labelY + 24);
    }

    // Botón crema y pie.
    rounded(ctx, pad.x, bottom, W - 2 * pad.x, ctaH, ctaH / 2);
    ctx.fillStyle = C.crema;
    ctx.fill();
    font(ctx, 500, cs, TIT);
    ctx.fillStyle = '#111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cfg.codigo_referido ? `Crea tu cuenta en LBank · código ${cfg.codigo_referido}` : 'Crea tu cuenta en LBank y participa', W / 2, bottom + ctaH / 2 + 2);
    font(ctx, 400, 22, BODY);
    ctx.fillStyle = C.texto3;
    ctx.textBaseline = 'alphabetic';
    foot.forEach((line, i) => ctx.fillText(line, W / 2, bottom + ctaH + 20 + 24 + i * 33));
  }

  function renderSelect() {
    const select = $('[data-adm-week]');
    const weeks = data.semanas.filter((w) => !w.prueba && w.participantes.some((p) => p.puesto));
    const current = select.value;
    select.replaceChildren(
      ...weeks.map((w) => {
        const o = el('option', '', `Semana ${weekNo(w)} · ${range(w)}${w.estado === 'finalizada' ? '' : ' (provisional)'}`);
        o.value = w.id;
        return o;
      })
    );
    // Por defecto, la última semana cerrada (la de los ganadores).
    const pick = weeks.find((w) => w.id === current) || weeks.find((w) => w.estado === 'finalizada') || weeks[0];
    if (pick) select.value = pick.id;
    drawSelected();
  }

  async function drawSelected() {
    const week = data.semanas.find((w) => w.id === $('[data-adm-week]').value);
    if (!week) return;
    await loadAssets();
    for (const format of ['historia', 'post']) drawImage($(`[data-adm-canvas="${format}"]`), week, data.config, format);
  }

  function download(format) {
    const id = $('[data-adm-week]').value;
    $(`[data-adm-canvas="${format}"]`).toBlob((blob) => {
      const a = el('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${id}-${format}.png`;
      document.body.append(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
    }, 'image/png');
  }

  // ---------- Solicitudes de cashback (GET/POST /api/admin/cashback) ----------

  const CB_API = API.replace('/torneo', '/cashback');
  const CB_STATE = { pendiente: 'Pendiente', aprobado: 'Aprobado', rechazado: 'Rechazado' };
  let cbList = [];
  const day = (ms) => (ms ? new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Shanghai' }) : '—');
  const usdt = (n) => `${nf2.format(n || 0)} USDT`;

  async function cbApi(method = 'GET', body) {
    const res = await fetch(CB_API, { method, headers: { Authorization: `Bearer ${store.get()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return res.json().catch(() => ({}));
  }

  async function loadCashback() {
    const msg = $('[data-adm-cb-msg]');
    const json = await cbApi().catch(() => ({}));
    if (expired(json)) return;
    if (!json.ok) {
      msg.hidden = false;
      msg.textContent = ERRORS[json.code] || 'No se han podido cargar las solicitudes de cashback.';
      return;
    }
    msg.hidden = true;
    cbList = json.solicitudes || [];
    renderCashback();
  }

  function renderCashback() {
    const filter = $('[data-adm-cb-filter]').value;
    const pending = cbList.filter((s) => s.estado === 'pendiente').length;
    const chip = $('[data-adm-cb-chip]');
    chip.textContent = pending ? `${pending} por aprobar` : 'Nada por aprobar';
    const badge = $('[data-adm-side-cb]');
    badge.hidden = !pending;
    badge.textContent = String(pending);
    chip.className = `chip${pending ? ' chip--error' : ' chip--ok'}`;
    // Pendientes: las más antiguas primero.
    const list = cbList.filter((s) => !filter || s.estado === filter).sort((a, b) => (filter === 'pendiente' ? a.solicitado - b.solicitado : b.solicitado - a.solicitado));
    const box = $('[data-adm-cb]');
    if (!list.length) {
      box.replaceChildren(el('li', 'adm-cb__empty', filter === 'pendiente' ? 'No hay solicitudes pendientes.' : 'No hay solicitudes.'));
      return;
    }
    box.replaceChildren(
      ...list.map((s) => {
        const d = s.datos || {};
        const li = el('li', `adm-cb__item is-${s.estado}`);
        const head = el('div', 'adm-cb__head');
        const who = el('div', 'adm-cb__who');
        who.append(el('strong', 'adm-cb__uid', s.uid), el('span', '', s.email));
        head.append(who, el('span', `chip adm-cb__state is-${s.estado}`, CB_STATE[s.estado] || s.estado));
        const facts = el('dl', 'adm-cb__facts');
        const fact = (k, v) => {
          const w = el('div');
          w.append(el('dt', '', k), el('dd', '', v));
          facts.append(w);
        };
        fact('Solicitado', s.solicitado ? when(s.solicitado) : '—');
        fact('Depósito', d.deposito ? (Number.isFinite(d.depositoUsdt) ? usdt(d.depositoUsdt) : 'Sí (mínimo cumplido)') : 'No');
        fact('Volumen semana', usdt(d.volSemana));
        fact('Volumen mes', usdt(d.volMes));
        fact('Mes anterior', usdt(d.volMesAnterior));
        fact('Volumen total', usdt(d.volTotal));
        fact('Última operación', day(d.ultimaOperacion));
        fact('Socio desde', day(d.socioDesde));
        if (s.estado === 'aprobado') fact('Cashback desde', day(s.desde));
        if (s.revisado) fact(s.estado === 'aprobado' ? 'Aprobado' : 'Revisado', when(s.revisado));
        const actions = el('div', 'adm-actions adm-cb__actions');
        const button = (label, estado, cls) => {
          const b = el('button', `btn${cls ? ` ${cls}` : ''}`, label);
          b.type = 'button';
          b.addEventListener('click', () => review(s, estado, b));
          actions.append(b);
        };
        if (s.estado !== 'aprobado') button('Aprobar', 'aprobado');
        if (s.estado !== 'rechazado') button('Rechazar', 'rechazado', 'btn--line');
        if (s.estado !== 'pendiente') button('Volver a pendiente', 'pendiente', 'btn--line');
        li.append(head, facts, actions);
        return li;
      })
    );
  }

  async function review(s, estado, button) {
    const ask = { aprobado: `¿Aprobar el cashback de ${s.uid}? Hazlo después de darlo de alta en LBANK.`, rechazado: `¿Rechazar la solicitud de ${s.uid}?`, pendiente: `¿Volver a poner pendiente la solicitud de ${s.uid}?` }[estado];
    if (!confirm(ask)) return;
    button.disabled = true;
    const json = await cbApi('POST', { id: s.id, estado }).catch(() => ({}));
    if (!json.ok) {
      button.disabled = false;
      const msg = $('[data-adm-cb-msg]');
      msg.hidden = false;
      msg.textContent = ERRORS[json.code] || 'No se ha podido guardar. Inténtalo de nuevo.';
      return;
    }
    cbList = cbList.map((x) => (x.id === s.id ? json.solicitud : x));
    renderCashback();
  }

  // ---------- Consultar UID (GET /api/admin/uid, src/consulta.js) ----------

  const UID_API = API.replace('/torneo', '/uid');
  const UID_ERRORS = { invalid_uid: 'Ese UID no tiene el formato de LBANK (LBA… o solo números).', bad_date: 'Elige una fecha de hoy o anterior.', busy: 'LBANK está ocupado ahora mismo. Prueba en un minuto.', unavailable: 'LBANK no ha respondido. Prueba en un minuto.' };
  const nf4 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const usdt4 = (n) => `${nf4.format(n || 0)} USDT`;
  const uidForm = $('[data-adm-uid]');
  // Por defecto, hace 30 días; LBANK deja pedir 90 como mucho.
  uidForm.elements.desde.value = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  uidForm.elements.desde.max = new Date().toISOString().slice(0, 10);
  uidForm.elements.desde.min = new Date(Date.now() - 89 * 864e5).toISOString().slice(0, 10);

  uidForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('[data-adm-uid-msg]');
    const out = $('[data-adm-uid-out]');
    const uid = uidForm.elements.uid.value.replace(/\s+/g, '').toUpperCase();
    uidForm.elements.uid.value = uid;
    const button = uidForm.querySelector('button');
    button.disabled = true;
    msg.hidden = false;
    msg.textContent = 'Preguntando a LBANK…';
    out.replaceChildren();
    const q = new URLSearchParams({ uid, desde: uidForm.elements.desde.value });
    const json = await fetch(`${UID_API}?${q}`, { headers: { Authorization: `Bearer ${store.get()}` } })
      .then((r) => r.json())
      .catch(() => ({}));
    button.disabled = false;
    if (expired(json)) return;
    if (!json.ok) {
      msg.textContent = UID_ERRORS[json.code] || ERRORS[json.code] || 'No se ha podido consultar. Inténtalo de nuevo.';
      return;
    }
    msg.hidden = true;
    out.replaceChildren(uidResult(json));
  });

  // Tablas anchas: en el móvil se deslizan de lado en vez de ensanchar la página.
  function scrollable(table) {
    const w = el('div', 'adm-uid__scroll');
    w.append(table);
    return w;
  }

  // Depósitos de su cuenta (lo único de sus movimientos que da LBANK).
  function depositsBlock(list) {
    const wrap = el('div', 'adm-uid__moves');
    wrap.append(el('h3', 'adm-uid__h', 'Depósitos'));
    if (!list) {
      wrap.append(el('p', 'adm-uid__raw', 'LBANK no ha respondido con los depósitos. Prueba otra vez en un minuto.'));
      return wrap;
    }
    if (!list.length) {
      wrap.append(el('p', 'adm-uid__raw', 'Ningún depósito en esas fechas.'));
      return wrap;
    }
    const done = list.filter((d) => /complet/i.test(d.status));
    const byAsset = {};
    done.forEach((d) => (byAsset[d.asset] = (byAsset[d.asset] || 0) + d.amount));
    const table = el('table', 'adm-uid__days adm-uid__deps');
    const tr = (cells, tag = 'td') => {
      const row = el('tr');
      cells.forEach((c) => row.append(el(tag, '', c)));
      return row;
    };
    const thead = el('thead');
    thead.append(tr(['Fecha', 'Cantidad', 'Tipo', 'Estado'], 'th'));
    const tbody = el('tbody');
    list.forEach((d) => tbody.append(tr([d.time ? when(d.time) : '—', `${nf4.format(d.amount)} ${d.asset}`, d.kind || '—', d.status || '—'])));
    table.append(thead, tbody);
    wrap.append(scrollable(table), el('p', 'adm-uid__raw', `Total depositado (completados): ${Object.entries(byAsset).map(([a, n]) => `${nf4.format(n)} ${a}`).join(' · ') || '0'}`));
    return wrap;
  }

  function uidResult(r) {
    const box = el('div', 'adm-uid__out');
    const head = el('div', 'adm-cb__head');
    const who = el('div', 'adm-cb__who');
    who.append(el('strong', 'adm-cb__uid', r.uid), el('span', '', `Desde el ${day(Date.parse(`${r.desde}T12:00:00+08:00`))} hasta ahora`));
    const ok = r.invited && r.direct;
    head.append(who, el('span', `chip ${ok ? 'chip--ok' : 'chip--error'}`, !r.invited ? 'No es tu referido' : r.direct ? 'Referido directo' : 'Referido de otro'));
    box.append(head);
    if (!r.invited) return box;
    const t = r.total;
    const facts = el('dl', 'adm-cb__facts');
    const fact = (k, v, cls) => {
      const w = el('div', cls || '');
      w.append(el('dt', '', k), el('dd', '', v));
      facts.append(w);
    };
    fact('Volumen futuros', usdt(t.volume));
    fact('Comisión', usdt4(t.fee));
    if (t.paid !== null) fact('Pagó de verdad', usdt4(t.paid));
    if (t.discount !== null) fact('Diferencia (bonos, cupones o descuento)', usdt4(t.discount));
    fact('10 % de su comisión', usdt4(t.share), 'adm-uid__share');
    box.append(facts);
    // Lo que trae LBANK tal cual, por si el descuento viene en otro campo.
    const extra = Object.entries(r.lbank || {});
    if (extra.length) box.append(el('p', 'adm-uid__raw', `LBANK (resumen tal cual): ${extra.map(([k, v]) => `${k} ${nf4.format(v)}`).join(' · ')}`));
    box.append(depositsBlock(r.deposits));
    box.append(el('h3', 'adm-uid__h', 'Futuros día a día'));
    if (!r.days.length) {
      box.append(el('p', 'adm-uid__raw', 'Sin operaciones de futuros en esas fechas.'));
      return box;
    }
    const table = el('table', 'adm-uid__days');
    const tr = (cells, tag = 'td') => {
      const row = el('tr');
      cells.forEach((c) => row.append(el(tag, '', c)));
      return row;
    };
    const thead = el('thead');
    thead.append(tr(['Día', 'Volumen', 'Comisión', '10 %'], 'th'));
    const tbody = el('tbody');
    r.days.forEach((d) => tbody.append(tr([day(Date.parse(`${d.date}T12:00:00+08:00`)), usdt(d.volume), usdt4(d.fee), usdt4(d.fee * 0.1)])));
    table.append(thead, tbody);
    box.append(scrollable(table));
    return box;
  }

  // ---------- Arranque ----------

  $('[data-adm-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    if (!email || !password) return showLogin('Escribe tu email y tu contraseña.');
    form.classList.add('is-loading');
    const json = await fetch(LOGIN_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
      .then((r) => r.json())
      .catch(() => ({ code: 'unavailable' }));
    if (json.ok && json.token) {
      store.set(json.token);
      form.elements.password.value = '';
      await load();
    } else showLogin(ERRORS[json.code] || 'No se ha podido entrar. Inténtalo de nuevo.');
    form.classList.remove('is-loading');
  });
  document.querySelectorAll('[data-adm-run]').forEach((b) => b.addEventListener('click', () => run(b.dataset.admRun)));
  document.querySelectorAll('[data-adm-download]').forEach((b) => b.addEventListener('click', () => download(b.dataset.admDownload)));
  $('[data-adm-week]').addEventListener('change', drawSelected);
  $('[data-adm-cb-filter]').addEventListener('change', renderCashback);
  $('[data-adm-cb-reload]').addEventListener('click', loadCashback);
  $('[data-adm-logout]').addEventListener('click', () => {
    store.set('');
    clearInterval(poll);
    showLogin('');
  });
  if (store.get()) load();
})();
