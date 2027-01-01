/* ==========================================================================
   Administración (/socios/admin/): resumen y socios por día, semana o mes,
   estadísticas en directo, solicitudes de
   cashback (aprobar o rechazar) y Consultar UID (volumen, comisión y depósitos). Se entra con el email y la contraseña de la cuenta master
   (POST /api/admin/login); la sesión (8 horas) se guarda solo en esta pestaña.
   ========================================================================== */

(() => {
  const BASE = 'https://xztraders-socios.netlify.app/api/admin';
  const LOGIN_API = `${BASE}/login`;
  const KEY = 'xz_admin_sesion';
  try {
    sessionStorage.removeItem('xz_admin_key'); // la clave de antes ya no vale
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
  // Fallos que captura la administración: al registro («web_error», tipo
  // «capturado»), igual que logWeb en main.js. No los de red ni los códigos de
  // la API (esos los registra el servidor). Como mucho 5 por página.
  const sentErrors = new Set();
  const logAdm = (donde, err) => {
    if (!err || err.name === 'AbortError' || (err.name === 'TypeError' && /fetch|network|load/i.test(err.message))) return;
    const m = `${donde}: ${String(err.message ?? err)}`.slice(0, 200);
    if (navigator.webdriver || !navigator.sendBeacon || sentErrors.size >= 5 || sentErrors.has(m)) return;
    sentErrors.add(m);
    try {
      navigator.sendBeacon(`${BASE.replace(/\/admin$/, '')}/error`, JSON.stringify({ p: location.pathname, m, s: location.href, l: null, t: 'capturado' }));
    } catch { /* sin log: es el propio envío de errores */ }
  };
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
      } catch { // sin log: almacenamiento del navegador (privado o lleno)
        return '';
      }
    },
    set: (v) => {
      try {
        if (v) sessionStorage.setItem(KEY, v);
        else sessionStorage.removeItem(KEY);
      } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    },
  };

  const nf2 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
  const when = (ms) => new Date(ms).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  const ERRORS = {
    bad_credentials: 'Email o contraseña incorrectos.',
    no_session: 'La sesión ha caducado. Vuelve a entrar.',
    rate_limited: 'Demasiados intentos. Espera 15 minutos.',
    admin_not_configured: 'Falta SESSION_SECRET en Netlify.',
    unavailable: 'El servidor no responde. Inténtalo en un minuto.',
  };

  // Con la sesión, las solicitudes de cashback (y así se sabe que vale).
  async function load() {
    const json = await cbApi().catch((err) => (logAdm('admin entrar', err), { code: 'unavailable' }));
    if (!json.ok) {
      if (json.code === 'no_session') store.set('');
      showLogin(ERRORS[json.code] || 'No se ha podido cargar. Inténtalo de nuevo.');
      return false;
    }
    $('[data-adm-login]').hidden = true;
    $('[data-adm-content]').hidden = false;
    showCashback(json);
    showTab(location.hash.slice(1), false);
    loadStats();
    loadPanel(true);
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
    if (pane.id === 'estadisticas' && $('[data-adm-content]') && !$('[data-adm-content]').hidden) loadStats();
    if (pane.id === 'revenue' && store.get()) loadRevenue();
    if ((pane.id === 'resumen' || pane.id === 'socios') && store.get() && !$('[data-adm-content]').hidden) loadPanel();
  }
  // Los enlaces internos (#pagos-volumen…) también cambian de sección.
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));

  // Sesión caducada (8 horas) a mitad de uso: otra vez al acceso.
  function expired(json) {
    if (json?.code !== 'no_session') return false;
    store.set('');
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

  // ---------- Solicitudes de cashback (GET/POST /api/admin/cashback) ----------

  const CB_API = `${BASE}/cashback`;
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
    const json = await cbApi().catch((err) => (logAdm('admin cashback', err), {}));
    if (expired(json)) return;
    if (!json.ok) {
      msg.hidden = false;
      msg.textContent = ERRORS[json.code] || 'No se han podido cargar las solicitudes de cashback.';
      return;
    }
    showCashback(json);
  }
  function showCashback(json) {
    $('[data-adm-cb-msg]').hidden = true;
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
    const json = await cbApi('POST', { id: s.id, estado }).catch((err) => (logAdm('admin cashback cambiar', err), {}));
    if (!json.ok) {
      button.disabled = false;
      const msg = $('[data-adm-cb-msg]');
      msg.hidden = false;
      msg.textContent = ERRORS[json.code] || 'No se ha podido guardar. Inténtalo de nuevo.';
      return;
    }
    cbList = cbList.map((x) => (x.id === s.id ? json.solicitud : x));
    renderCashback();
    // Al aprobar, el servidor manda el correo «Cashback aprobado» al socio: di si salió.
    const note = { enviado: `Aprobado. Le hemos mandado el correo a ${s.uid}.`, fallo: `Aprobado, pero el correo a ${s.uid} no ha salido (queda en el registro).`, sin_email: `Aprobado. ${s.uid} no tiene email: no se ha mandado correo.` }[json.correo];
    if (note) {
      const msg = $('[data-adm-cb-msg]');
      msg.hidden = false;
      msg.textContent = note;
    }
  }

  // ---------- Consultar UID (GET /api/admin/uid, src/consulta.js) ----------

  const UID_API = `${BASE}/uid`;
  const UID_ERRORS = { invalid_uid: 'Ese UID no tiene el formato de LBANK (LBA… o solo números).', bad_date: 'Elige una fecha de hoy o anterior.', busy: 'LBANK está ocupado ahora mismo. Prueba en un minuto.', unavailable: 'LBANK no ha respondido. Prueba en un minuto.' };
  const nf4 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const usdt4 = (n) => `${nf4.format(n || 0)} USDT`;
  const nf8 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 8 });
  // «11 dic, 20:09» (hora de España), corto para el móvil. El día («18 dic»): shortDay, más abajo.
  const shortWhen = (ms) => {
    const t = new Date(ms);
    const d = t.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' });
    return `${d}, ${t.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })}`;
  };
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
      .catch((err) => (logAdm('admin uid', err), {}));
    button.disabled = false;
    if (expired(json)) return;
    if (!json.ok) {
      msg.textContent = UID_ERRORS[json.code] || ERRORS[json.code] || 'No se ha podido consultar. Inténtalo de nuevo.';
      return;
    }
    msg.hidden = true;
    out.replaceChildren(uidResult(json));
  });

  // Correos de prueba: un ejemplo de cada correo de rescate al email del dueño.
  const mailForm = $('[data-adm-mail]');
  const MAIL_ERRORS = { muy_seguido: 'Acabas de pedirlos. Espera 2 minutos.', no_destino: 'Falta tu email (REPORT_TO) o la clave de los correos en Netlify.', unavailable: 'El servicio de correos no ha respondido. Prueba en un minuto.' };
  mailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('[data-adm-mail-msg]');
    const button = mailForm.querySelector('button');
    button.disabled = true;
    msg.hidden = false;
    msg.textContent = 'Enviando…';
    const json = await fetch(`${BASE}/correos-prueba`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${store.get()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ todos: mailForm.elements.todos.value === '1', exchange: mailForm.elements.exchange.value }),
    })
      .then((r) => r.json())
      .catch((err) => (logAdm('admin uid', err), {}));
    button.disabled = false;
    if (expired(json)) return;
    msg.textContent = json.ok ? `Listo: ${json.enviados} correos enviados a tu email. Pueden tardar un minuto; mira también en Spam y Promociones.` : MAIL_ERRORS[json.code] || ERRORS[json.code] || 'No se han podido enviar. Inténtalo de nuevo.';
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
    thead.append(tr(['Fecha', 'Cantidad', 'Estado'], 'th'));
    const tbody = el('tbody');
    // Tres columnas, para que quepa en el móvil: el tipo, debajo de la fecha.
    list.forEach((d) => {
      const row = tr(['', `${nf4.format(d.amount)} ${d.asset}`, d.status || '—']);
      row.firstChild.append(d.time ? shortWhen(d.time) : '—');
      if (d.kind) row.firstChild.append(el('small', 'adm-uid__kind', d.kind));
      tbody.append(row);
    });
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
    thead.append(tr(['Día', 'Volumen', 'Comisión', '10 %', 'Le devolvió LBANK'], 'th'));
    thead.querySelector('th:nth-child(2)').className = 'adm-uid__vol';
    thead.querySelector('th:nth-child(5)').className = 'adm-uid__back-h';
    const tbody = el('tbody');
    // Sin «USDT» en cada celda ni el año (sale arriba): así cabe en el móvil.
    // En el móvil, el volumen va en pequeño debajo del día (sin su columna).
    const cells = new Map(); // día → celda de «Le devolvió LBANK»
    r.days.forEach((d) => {
      const row = tr(['', nf2.format(d.volume || 0), nf4.format(d.fee || 0), nf4.format((d.fee || 0) * 0.1), '…']);
      row.children[0].append(shortDay(d.date), el('small', 'adm-uid__vol-m', `${nf2.format(d.volume || 0)} vol.`));
      row.children[1].className = 'adm-uid__vol';
      row.children[3].className = 'adm-uid__ten';
      row.children[4].className = 'adm-uid__back is-wait';
      cells.set(d.date, { cell: row.children[4], share: (d.fee || 0) * 0.1 });
      tbody.append(row);
    });
    table.append(thead, tbody);
    box.append(
      scrollable(table),
      el('p', 'adm-uid__raw', 'Importes en USDT. Días de LBANK (de 17:00 a 17:00 en España, en invierno). «Le devolvió LBANK»: lo que LBANK le ingresó ese día de tu comisión (lo paga a las 3:02 del día siguiente). En rojo, si es menos del 10 % de su comisión.'),
    );
    fillReceived(r.uid, cells);
    return box;
  }

  // «Le devolvió LBANK» (GET /api/admin/uid?devuelto=…): de 5 en 5 días, uno
  // detrás de otro (LBANK deja pocas consultas), rellenando la columna.
  let receivedRun = 0;
  async function fillReceived(uid, cells) {
    const run = ++receivedRun;
    const days = [...cells.keys()];
    for (let i = 0; i < days.length; i += 5) {
      const batch = days.slice(i, i + 5);
      const q = new URLSearchParams({ uid, devuelto: batch.join(',') });
      const json = await fetch(`${UID_API}?${q}`, { headers: { Authorization: `Bearer ${store.get()}` } })
        .then((r) => r.json())
        .catch((err) => (logAdm('admin uid', err), {}));
      if (run !== receivedRun) return; // otra consulta: esta ya no se ve
      const byDay = new Map((json.ok ? json.dias : []).map((d) => [d.date, d]));
      for (const date of batch) showReceived(cells.get(date), byDay.get(date));
    }
  }
  function showReceived({ cell, share }, d) {
    cell.classList.remove('is-wait', 'is-ok', 'is-low');
    if (d?.estado === 'ok') {
      // Bien si llega al 10 % (con medio céntimo de margen por los redondeos de LBANK).
      const low = d.devuelto + Math.max(0.00005, share * 0.005) < share;
      cell.textContent = nf4.format(d.devuelto);
      cell.dataset.exacto = nf8.format(d.devuelto); // lo que ingresó LBANK, con sus 8 decimales
      cell.classList.add(low ? 'is-low' : 'is-ok');
      cell.title = `${nf8.format(d.devuelto)} USDT. ${low ? `Faltan ≈ ${nf4.format(share - d.devuelto)} USDT` : 'Cuadra con el 10 %'}`;
      if (low) cell.append(el('small', 'adm-uid__miss', `faltan ${nf4.format(share - d.devuelto)}`));
    } else if (d?.estado === 'pendiente') {
      cell.textContent = 'Aún no';
      cell.title = 'LBANK lo paga a las 3:02 del día siguiente';
    } else {
      cell.textContent = '—';
      cell.title = 'LBANK no ha respondido. Vuelve a consultar en un minuto.';
    }
  }

  // ---------- Estadísticas en directo (GET /api/admin/estadisticas) ----------

  const ST_API = `${BASE}/estadisticas`;
  const ST_EVERY_MS = 30_000;
  const nf = new Intl.NumberFormat('es-ES');
  const hour = (ms) => new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Madrid' });
  const shortDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  let stDay = 'hoy';
  let stTimer = 0;
  let stBusy = false;

  const statsVisible = () => !$('[data-adm-content]').hidden && !$('#estadisticas').hidden && document.visibilityState === 'visible';

  async function loadStats() {
    clearTimeout(stTimer);
    if (!statsVisible() || stBusy) return;
    stBusy = true;
    const chip = $('[data-adm-st-chip]');
    chip.classList.add('is-loading');
    const json = await fetch(`${ST_API}?dia=${stDay}`, { headers: { Authorization: `Bearer ${store.get()}` } })
      .then((res) => res.json())
      .catch((err) => (logAdm('admin estadísticas', err), { code: 'unavailable' }));
    stBusy = false;
    chip.classList.remove('is-loading');
    if (expired(json)) return;
    const msg = $('[data-adm-st-msg]');
    if (!json.ok) {
      msg.hidden = false;
      msg.textContent = `${ERRORS[json.code] || 'No se han podido cargar las estadísticas.'} Se reintenta solo.`;
    } else {
      msg.hidden = true;
      renderStats(json.estadisticas);
    }
    stTimer = setTimeout(loadStats, ST_EVERY_MS);
    loadExchange();
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && loadStats());

  const card = (title, ...children) => {
    const box = el('section', 'adm-st__card');
    box.append(el('h3', 'adm-st__h', title), ...children.filter(Boolean));
    return box;
  };
  const kpis = (items) => {
    const grid = el('div', 'adm-st__kpis');
    for (const [label, value, note, tone] of items) {
      const k = el('div', `adm-st__kpi${tone ? ` is-${tone}` : ''}`);
      k.append(el('span', 'adm-st__label', label), el('strong', 'adm-st__value', typeof value === 'string' ? value : nf.format(value || 0)));
      if (note) k.append(el('small', 'adm-st__note', note));
      grid.append(k);
    }
    return grid;
  };
  // Lista con barras: [nombre, número]. La barra, con una variable CSS (CSSOM: la CSP no deja style="").
  const bars = (rows, empty = 'Nada todavía.') => {
    if (!rows.length || rows.every(([, n]) => !n)) return el('p', 'adm-st__empty', empty);
    const max = Math.max(...rows.map(([, n]) => n), 1);
    const list = el('ul', 'adm-st__bars');
    for (const [name, n] of rows) {
      const li = el('li');
      const bar = el('span', 'adm-st__bar');
      bar.style.setProperty('--w', `${Math.max(2, (n / max) * 100)}%`);
      li.append(el('span', 'adm-st__name', name), el('span', 'adm-st__num', nf.format(n)), bar);
      list.append(li);
    }
    return list;
  };
  const table = (head, rows) => {
    const t = el('table', 'adm-uid__days adm-st__table');
    const thead = el('thead');
    const hr = el('tr');
    head.forEach((h) => hr.append(el('th', '', h)));
    thead.append(hr);
    const tbody = el('tbody');
    for (const row of rows) {
      const tr = el('tr');
      row.forEach((c) => tr.append(el('td', '', c)));
      tbody.append(tr);
    }
    t.append(thead, tbody);
    return scrollable(t);
  };

  // Gráfico de 14 días: barras de páginas vistas y, encima, los registros.
  function chart(serie) {
    const box = el('div', 'adm-st__chart');
    const max = Math.max(...serie.map((d) => d.paginas), 1);
    for (const d of serie) {
      const col = el('div', 'adm-st__col');
      col.title = `${shortDay(d.dia)}: ${nf.format(d.paginas)} páginas vistas · ${nf.format(d.entradas)} visitas nuevas · ${nf.format(d.registros)} registros`;
      const bar = el('span', 'adm-st__colbar');
      bar.style.setProperty('--h', `${Math.max(2, (d.paginas / max) * 100)}%`);
      if (d.registros) bar.append(el('b', 'adm-st__reg', `+${d.registros}`));
      col.append(el('small', 'adm-st__colnum', nf.format(d.paginas)), bar, el('span', 'adm-st__coldate', shortDay(d.dia).replace('.', '')));
      box.append(col);
    }
    const legend = el('p', 'adm-st__legend', 'Barras: páginas vistas cada día. +N: registros de ese día.');
    const wrap = el('div');
    wrap.append(box, legend);
    return wrap;
  }

  function renderStats(e) {
    const label = e.cuando === 'hoy' ? 'Hoy' : 'Ayer';
    const chip = $('[data-adm-st-chip]');
    chip.textContent = e.cuando === 'hoy' ? `En directo · ${hour(e.actualizado)}` : `Ayer · ${shortDay(e.dia)}`;
    const t = e.totales;
    const p = e.periodo;
    const out = [];
    if (e.alertas.length) {
      const list = el('ul', 'adm-st__alerts');
      e.alertas.forEach((a) => list.append(el('li', '', a)));
      out.push(list);
    }
    out.push(
      card('Usuarios', kpis([
        ['Socios totales', t.socios, 'con el email confirmado'],
        [`Nuevos ${label.toLowerCase()}`, p.confirmados, `${nf.format(e.registrados.length)} cuentas creadas`, 'up'],
        ['Nuevos en 7 días', t.nuevos7],
        ['Nuevos en 30 días', t.nuevos30],
        ['Con depósito', t.depositados, t.socios ? `${Math.round((t.depositados / t.socios) * 100)} % de los socios` : ''],
        ['Han operado', t.operaron],
        ['Sin confirmar el email', t.sinConfirmar, 'registros sin terminar'],
      ])),
      card(`${label} en la web`, kpis([
        ['Páginas vistas', e.visitas.paginas, `${nf.format(e.visitas.publicas)} públicas · ${nf.format(e.visitas.socios)} de socios`],
        ['Visitas nuevas', e.visitas.entradas, 'llegan de fuera'],
        ['Entradas a la cuenta', p.entradas, `${nf.format(p.conEntrada)} socios distintos`],
        ['Depósitos nuevos', p.depositosNuevos, '', p.depositosNuevos ? 'up' : ''],
        ['Primeras operaciones', p.primerasOperaciones, '', p.primerasOperaciones ? 'up' : ''],
        ['Solicitudes de cashback', p.solicitudesCashback, `${nf.format(e.cashback.pendientes)} pendientes en total`, e.cashback.pendientes ? 'warn' : ''],
        ['Emails enviados', e.emails.total],
        ['Bajas de los emails', p.bajas],
      ])),
      card('Últimos 14 días', chart(e.serie)),
    );
    const two = el('div', 'adm-st__two');
    two.append(
      card('Socios por fase', bars(e.totales.fases)),
      card('Por exchange', bars(e.totales.exchanges)),
      card(`Páginas más vistas · ${label.toLowerCase()}`, bars(e.visitas.top, 'Sin visitas todavía.')),
      card(`Registro guiado (/empezar/) · ${label.toLowerCase()}`, bars(e.embudo, 'Nadie ha empezado todavía.')),
      card(`Qué exchange eligen · ${label.toLowerCase()}`, bars(e.embudoDetalle?.exchanges || [], 'Nadie ha elegido todavía.')),
    );
    out.push(two);
    // Registro guiado al detalle: por exchange, % que sigue, dónde se queda la gente y errores.
    const d = e.embudoDetalle;
    if (d) {
      const noEx = ['bienvenida', 'exchange'];
      const steps = table(
        ['Paso', label, 'LBANK', 'BingX', 'Sigue', '7 días'],
        d.pasos.map((x) => [x.name, nf.format(x.total), noEx.includes(x.key) ? '—' : nf.format(x.lbank), noEx.includes(x.key) ? '—' : nf.format(x.bingx), x.sigue == null ? '—' : `${x.sigue} %`, nf.format(x.semana)]),
      );
      steps.classList.add('adm-st__funnel');
      const detail = [
        steps,
        el('p', 'adm-st__note', d.atasco),
        el('p', 'adm-st__note', `Volvieron para seguir: ${nf.format(d.vuelven.total)} (LBANK ${nf.format(d.vuelven.lbank)} · BingX ${nf.format(d.vuelven.bingx)}).`),
      ];
      if (d.errores.length) detail.push(el('p', 'adm-st__note', `Por qué no pudieron crear la cuenta: ${d.errores.map(([n, k]) => `${n} (${nf.format(k)})`).join(' · ')}.`));
      out.push(card(`Registro guiado al detalle · ${label.toLowerCase()}`, ...detail));
    }
    out.push(
      card(
        `Registros · ${label.toLowerCase()} (${e.registrados.length})`,
        e.registrados.length
          ? table(['Hora', 'Email', 'UID', 'Exchange', 'Email confirmado', 'UID'], e.registrados.map((a) => [a.at ? hour(Date.parse(a.at)).slice(0, 5) : '—', a.email, a.uid, a.exchange, a.confirmado ? 'Sí' : 'No', a.uidEstado]))
          : el('p', 'adm-st__empty', 'Nadie se ha registrado todavía.'),
      ),
    );
    if (e.depositos.length || e.primeras.length) {
      const moves = el('div', 'adm-st__two');
      moves.append(
        card(`Depósitos nuevos (${e.depositos.length})`, e.depositos.length ? table(['Email', 'UID', 'Exchange'], e.depositos.map((a) => [a.email, a.uid, a.exchange])) : el('p', 'adm-st__empty', 'Ninguno.')),
        card(`Primeras operaciones (${e.primeras.length})`, e.primeras.length ? table(['Email', 'UID', 'Exchange'], e.primeras.map((a) => [a.email, a.uid, a.exchange])) : el('p', 'adm-st__empty', 'Ninguna.')),
      );
      out.push(moves);
    }
    if (e.emails.auto.length) out.push(card(`Emails automáticos · ${label.toLowerCase()}`, bars(e.emails.auto)));
    $('[data-adm-st]').replaceChildren(...out);
  }

  // ---------- El exchange (GET /api/admin/exchange): registros, volumen y tu comisión ----------

  const EX_API = `${BASE}/exchange`;
  let exBusy = false;
  let exShown = false;
  const usd = (n) => `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(n || 0)} $`;
  const shortUsd = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : nf.format(Math.round(n)));

  async function loadExchange() {
    if (exBusy || !statsVisible()) return;
    exBusy = true;
    if (!exShown) $('[data-adm-ex]').replaceChildren(card('Tu equipo en LBANK', el('p', 'adm-st__empty', 'Pidiendo los datos a LBANK…')));
    const json = await fetch(EX_API, { headers: { Authorization: `Bearer ${store.get()}` } })
      .then((res) => res.json())
      .catch((err) => (logAdm('admin exchange', err), { code: 'unavailable' }));
    exBusy = false;
    if (expired(json)) return;
    if (!json.ok) {
      if (!exShown) $('[data-adm-ex]').replaceChildren(card('Tu equipo en LBANK', el('p', 'adm-st__empty', 'LBANK no ha respondido. Se reintenta solo.')));
      return;
    }
    exShown = true;
    renderExchange(json.exchange);
  }

  // Barras: volumen del equipo cada día; encima, tu comisión de ese día.
  function exChart(dias, withCommission) {
    const box = el('div', 'adm-st__chart');
    const max = Math.max(...dias.map((d) => d.vol), 1);
    dias.forEach((d, i) => {
      const col = el('div', 'adm-st__col');
      const today = i === dias.length - 1;
      col.title = `${shortDay(d.dia)}${today ? ' (hoy, por horas cerradas)' : ''}: ${usd(d.vol)} de volumen${withCommission && d.comision != null ? ` · tu comisión ${usd(d.comision)}` : ''}`;
      const bar = el('span', 'adm-st__colbar');
      bar.style.setProperty('--h', `${Math.max(2, (d.vol / max) * 100)}%`);
      // Arriba: tu comisión de ese día (en verde) o, sin comisión, el volumen.
      const top = withCommission
        ? el('small', 'adm-st__colnum adm-st__colnum--up', d.comision ? `+${nf.format(d.comision >= 10 ? Math.round(d.comision) : d.comision)}` : '')
        : el('small', 'adm-st__colnum', shortUsd(d.vol));
      col.append(top, bar, el('span', 'adm-st__coldate', today ? 'hoy' : shortDay(d.dia).replace('.', '')));
      box.append(col);
    });
    return box;
  }

  // Registros en LBANK y BingX juntos: cifras y la lista de hoy y ayer.
  function registrationsCard(x) {
    const parts = [['LBANK', x.lbank], ['BingX', x.bingx]].filter(([, p]) => p?.configurado && p.equipo);
    if (!parts.length) return null;
    const sum = (k) => parts.reduce((s, [, p]) => s + (p.equipo[k] || 0), 0);
    const split = (k) => (parts.length > 1 ? parts.map(([n, p]) => `${n} ${nf.format(p.equipo[k] || 0)}`).join(' · ') : '');
    const rows = parts
      .flatMap(([n, p]) => [...(p.registrosHoy || []).map((m) => ({ ...m, ex: n, hoy: true })), ...(p.registrosAyer || []).map((m) => ({ ...m, ex: n, hoy: false }))])
      .sort((a, b) => (b.at || 0) - (a.at || 0));
    const yes = (v) => (v ? 'Sí' : 'No');
    return card(
      'Registros en los exchanges',
      kpis([
        ['Hoy', sum('hoy'), split('hoy'), sum('hoy') ? 'up' : ''],
        ['Ayer', sum('ayer'), split('ayer')],
        ['En 7 días', sum('nuevos7'), split('nuevos7')],
        ['En 30 días', sum('nuevos30'), split('nuevos30')],
      ]),
      rows.length
        ? table(['Cuándo', 'Exchange', 'UID', 'Invitado', 'KYC', 'Depósito', 'Ha operado', 'En la web'], rows.map((m) => [`${m.hoy ? 'Hoy' : 'Ayer'} ${m.at ? hour(m.at).slice(0, 5) : ''}`, m.ex, m.uid, m.directo ? 'Directo' : 'Indirecto', yes(m.kyc), yes(m.deposito), yes(m.opero), yes(m.web)]))
        : el('p', 'adm-st__empty', 'Nadie se ha registrado hoy ni ayer con tus enlaces.'),
      el('p', 'adm-st__legend', 'Cuentas abiertas en el exchange con tu enlace o tu código (hora de España). «En la web»: si ya tiene cuenta en xztraders.com con ese UID.'),
    );
  }

  function renderExchange(x) {
    const out = [];
    const reg = registrationsCard(x);
    if (reg) out.push(reg);
    const lb = x.lbank;
    if (lb?.configurado) {
      const eq = lb.equipo;
      const dias = lb.dias || [];
      const hoy = dias.at(-1);
      const ayer = dias.at(-2);
      const items = [];
      if (eq) {
        items.push(['Equipo total', eq.total, `${nf.format(eq.directos)} directos · ${nf.format(eq.conDeposito)} con depósito`]);
      }
      if (lb.hoyOk && hoy) items.push(['Volumen hoy', usd(hoy.vol), `de tu equipo, por horas cerradas${hoy.tuVol ? ` · tú: ${usd(hoy.tuVol)}` : ''}`]);
      if (lb.volumenOk && ayer) items.push(['Volumen ayer', usd(ayer.vol), `comisiones de trading: ${usd(ayer.fee)}`]);
      if (lb.comision) {
        items.push(
          ['Tu comisión ayer', usd(lb.comision.ayer), 'lo que te pagó LBANK', lb.comision.ayer ? 'up' : ''],
          ['Tu comisión en 7 días', usd(lb.comision.d7)],
          ['Tu comisión en 30 días', usd(lb.comision.d30)],
        );
      }
      if (lb.pendiente != null) items.push(['Comisión por cobrar', usd(lb.pendiente), 'LBANK la paga al día siguiente']);
      const parts = [items.length ? kpis(items) : el('p', 'adm-st__empty', 'LBANK no ha dado datos todavía.')];
      if (dias.length && (lb.volumenOk || lb.hoyOk)) {
        parts.push(exChart(dias, Boolean(lb.comision)), el('p', 'adm-st__legend', `Barras: volumen de futuros de tu equipo cada día (sin el tuyo; pasa el ratón para ver la cifra). En verde: tu comisión de ese día, en $. Días de LBANK (hora de China: empiezan a las ${new Date(`${x.dia}T00:00:00+08:00`).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })} en España).`));
      }
      if (lb.errores?.length) parts.push(el('p', 'adm-st__empty', `No han llegado: ${lb.errores.map((e) => e.split(':')[0]).join(', ')}. Se reintenta solo.`));
      out.push(card(`Tu equipo en LBANK · ${hour(x.actualizado).slice(0, 5)}`, ...parts));
    }
    const bx = x.bingx;
    if (bx?.configurado) {
      const dias = bx.dias || [];
      const parts = [];
      if (dias.length) {
        parts.push(
          kpis([
            ['Volumen hoy', usd(dias.at(-1).vol), 'de tus invitados'],
            ['Volumen ayer', usd(dias.at(-2)?.vol || 0)],
            ['Invitados que operan', bx.operan, 'en 14 días'],
            ...(bx.equipo ? [['Equipo total', bx.equipo.total, `${nf.format(bx.equipo.directos)} directos · ${nf.format(bx.equipo.conDeposito)} con depósito`]] : []),
          ]),
          exChart(dias, false),
        );
      }
      if (bx.errores?.length) parts.push(el('p', 'adm-st__empty', `No han llegado: ${bx.errores.map((e) => e.split(':')[0]).join(', ')}. Se reintenta solo.`));
      out.push(card('Tu equipo en BingX', ...parts));
    }
    $('[data-adm-ex]').replaceChildren(...out);
  }

  // ---------- Revenue (GET /api/admin/revenue?periodo=hoy|1|7|mes|30) ----------

  const RV_API = `${BASE}/revenue`;
  let rvPeriod = 'mes';
  let rvBusy = false;
  const rvUsdt = (n) => (n == null ? '—' : `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} USDT`);
  const rvVol = (n) => (n == null ? '—' : `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(n)} USDT`);
  const rvDay = (ms) => new Date(ms + 8 * 3_600_000).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const rvParts = (r) => [['LBANK', r.lbank], ['BingX', r.bingx]].filter(([, p]) => p?.configurado);
  // La comisión de un exchange, o por qué no la hay.
  const rvCom = (p) => (p.comisionOk === false ? '— (no la da)' : p.sinDatos ? '— (mañana)' : rvUsdt(p.comision));
  const fetchRv = (periodo) =>
    fetch(`${RV_API}?periodo=${periodo}`, { headers: { Authorization: `Bearer ${store.get()}` } })
      .then((res) => res.json())
      .catch((err) => (logAdm('admin ingresos', err), { code: 'unavailable' }));

  // Arriba, siempre: la comisión de hoy y la de este mes. Debajo, el periodo elegido.
  // Una consulta tras otra (LBANK limita las consultas por segundo).
  async function loadRevenue() {
    if (rvBusy) return;
    rvBusy = true;
    const msg = $('[data-adm-rv-msg]');
    msg.hidden = false;
    msg.textContent = 'Pidiendo los datos a LBANK y BingX…';
    const got = {};
    for (const periodo of [...new Set(['hoy', 'mes', rvPeriod])]) {
      const json = await fetchRv(periodo);
      if (expired(json)) return (rvBusy = false);
      got[periodo] = json;
    }
    rvBusy = false;
    const sel = got[rvPeriod];
    if (!sel.ok) {
      msg.textContent = ERRORS[sel.code] || 'No han respondido. Prueba otra vez en un minuto.';
      return;
    }
    msg.hidden = true;
    renderRevenue(got.hoy.ok ? got.hoy.revenue : null, got.mes.ok ? got.mes.revenue : null, sel.revenue);
  }

  function rvLabel(r) {
    if (r.periodo === 'hoy') return 'hoy (aún sin pagar)';
    if (r.periodo === 'mes') return r.hasta < r.desde ? 'este mes (aún sin días cerrados)' : `este mes, del ${rvDay(r.desde)} al ${rvDay(r.hasta)}`;
    return r.dias === 1 ? `ayer, ${rvDay(r.desde)}` : `del ${rvDay(r.desde)} al ${rvDay(r.hasta)}`;
  }

  function renderRevenue(hoy, mes, r) {
    const out = [];
    const split = (x) => rvParts(x).map(([n, p]) => `${n} ${rvCom(p)}`).join(' · ');
    out.push(
      card(
        'Lo que te pagan',
        kpis([
          ['Hoy', hoy ? rvUsdt(hoy.total.comision) : '—', hoy ? `Aún sin pagar · ${split(hoy)}` : 'No ha llegado', hoy?.total.comision ? 'up' : ''],
          ['Este mes', mes ? rvUsdt(mes.total.comision) : '—', mes ? `${mes.hasta < mes.desde ? 'Sin días cerrados' : `Del ${rvDay(mes.desde)} al ${rvDay(mes.hasta)}`} · ${split(mes)}` : 'No ha llegado', mes?.total.comision ? 'up' : ''],
        ]),
        el('p', 'adm-st__legend', '«Hoy»: lo que LBANK aún no te ha pagado (antes de las 3:00 incluye también lo de ayer) y lo que BingX ya haya dado de hoy (si aún nada, pone «mañana»). «Este mes»: días cerrados, hasta ayer.'),
      ),
    );
    const parts = rvParts(r);
    if (!parts.length) {
      $('[data-adm-rv-out]').replaceChildren(el('p', 'adm-st__empty', 'No hay claves de LBANK ni de BingX en el servidor.'));
      return;
    }
    const hasVol = r.total.volumen != null;
    out.push(
      card(
        `LBANK + BingX · ${rvLabel(r)}`,
        kpis([
          ...(hasVol ? [['Volumen total', rvVol(r.total.volumen), parts.map(([n, p]) => `${n} ${rvVol(p.volumen)}`).join(' · ')]] : []),
          ['Te han pagado', rvUsdt(r.total.comision), split(r), r.total.comision ? 'up' : ''],
        ]),
        r.total.completo ? null : el('p', 'adm-st__empty', 'Falta algún dato (mira abajo): el total puede ser más alto.'),
        table(
          ['Exchange', 'Volumen de tus directos', 'Comisión que te pagan', 'Directos que operaron'],
          [
            ...parts.map(([n, p]) => [n, rvVol(p.volumen), rvCom(p), p.sinDatos ? '—' : nf.format(p.operaron || 0)]),
            ['Total', rvVol(r.total.volumen), rvUsdt(r.total.comision), nf.format(parts.reduce((t, [, p]) => t + (p.operaron || 0), 0))],
          ],
        ),
        el('p', 'adm-st__legend', 'Volumen: solo tus invitados directos (sin subafiliados ni tus operaciones). Comisión: lo que te paga cada exchange en total (LBANK, spot y futuros; no la separa por directos). Días de LBANK (hora de China).'),
        ...parts.filter(([, p]) => p.errores?.length).map(([n, p]) => el('p', 'adm-st__empty', `${n}: no han llegado ${p.errores.map((e) => e.split(':')[0]).join(', ')}. Prueba otra vez en un minuto.`)),
      ),
    );
    $('[data-adm-rv-out]').replaceChildren(...out);
  }

  document.querySelectorAll('[data-adm-rv-days]').forEach((b) =>
    b.addEventListener('click', () => {
      rvPeriod = b.dataset.admRvDays;
      document.querySelectorAll('[data-adm-rv-days]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      loadRevenue();
    }),
  );

  // ---------- Comprobar el 10 % (GET /api/admin/kickback) ----------

  const KB_API = `${BASE}/kickback`;
  const KB_KEY = 'xz_adm_cambio';
  const kbForm = $('[data-adm-kb]');
  try {
    kbForm.cambio.value = localStorage.getItem(KB_KEY) || '';
  } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }

  async function loadKickback() {
    const msg = $('[data-adm-kb-msg]');
    const btn = kbForm.querySelector('button');
    const local = kbForm.cambio.value;
    try {
      localStorage.setItem(KB_KEY, local);
    } catch { /* sin log: almacenamiento del navegador (privado o lleno) */ }
    const ms = local ? new Date(local).getTime() : NaN;
    btn.disabled = true;
    msg.hidden = false;
    msg.textContent = 'Mirando las operaciones en LBANK…';
    const json = await fetch(`${KB_API}${Number.isFinite(ms) ? `?cambio=${ms}` : ''}`, { headers: { Authorization: `Bearer ${store.get()}` } })
      .then((res) => res.json())
      .catch((err) => (logAdm('admin kickback', err), { code: 'unavailable' }));
    btn.disabled = false;
    if (expired(json)) return;
    if (!json.ok) {
      msg.textContent = ERRORS[json.code] || 'LBANK no ha respondido. Prueba otra vez en un minuto.';
      return;
    }
    msg.hidden = true;
    renderKickback(json.kickback);
  }

  function renderKickback(k) {
    const out = [];
    const v = k.veredicto;
    if (v) {
      const box = el('div', `adm-kb__verdict is-${v.clave}`);
      box.append(el('strong', '', v.texto));
      out.push(box);
    }
    const rows = k.socios || [];
    if (rows.length) {
      const reg = (r) => (r.registro ? new Date(r.registro).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Europe/Madrid' }) : '—');
      const usd = (n) => (n == null ? '—' : `${nf.format(n)} $`);
      const gets = (r) => (!k.hayDespues ? 'Mañana' : !r.feeDespues ? 'No ha operado' : r.recibeDespues > 0 ? 'Sí' : 'No');
      out.push(
        card(
          'Socio a socio',
          table(
            ['UID', 'Registro', 'Antiguo', 'Operaciones antes / después', 'Comisión pagada antes', 'Recibió antes', 'Comisión pagada después', 'Recibió después', '¿Le llega el 10 %?', 'Pendiente (2 días)'],
            rows.map((r) => [r.uid, reg(r), r.antiguo == null ? '—' : r.antiguo ? 'Sí' : 'No (nuevo)', `${nf.format(r.opsAntes)} / ${nf.format(r.opsDespues)}`, usd(r.feeAntes), usd(r.recibeAntes), k.hayDespues ? usd(r.feeDespues) : '—', k.hayDespues ? usd(r.recibeDespues) : '—', gets(r), r.pendientePct == null ? '—' : `${usd(r.pendiente)} (${nf.format(r.pendientePct)} %)`]),
          ),
          el('p', 'adm-st__legend', `«Antes»: los 3 días de LBANK anteriores al cambio. «Recibió»: la comisión que LBANK le ha dado a ese socio (un socio normal recibe 0; si le llega tu 10 %, recibe algo). Sale al día siguiente de operar. «Pendiente»: lo que LBANK aún no ha pagado de sus operaciones de los 2 últimos días, y qué % es de su comisión: si cambia de un día para otro, es que ha cambiado el reparto.`),
        ),
      );
    }
    if (k.errores?.length) out.push(el('p', 'adm-st__empty', `No han llegado: ${k.errores.map((e) => e.split(':')[0]).join(', ')}. Prueba otra vez en un minuto.`));
    $('[data-adm-kb-out]').replaceChildren(...out);
  }
  kbForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loadKickback();
  });

  document.querySelectorAll('[data-adm-st-day]').forEach((b) =>
    b.addEventListener('click', () => {
      stDay = b.dataset.admStDay;
      document.querySelectorAll('[data-adm-st-day]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      loadStats();
    }),
  );
  $('[data-adm-st-reload]').addEventListener('click', loadStats);

  // ---------- Resumen y Socios por día, semana o mes (GET /api/admin/panel, src/panel.js) ----------
  // Las dos pestañas usan el mismo periodo y los mismos datos.

  const PN_API = `${BASE}/panel`;
  const PN_EVERY_MS = 60_000;
  const PN_VIEWS = [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']];
  const PN_PHASE = { uid: 'UID sin validar', deposito: 'Sin depósito', operar: 'Depositó, sin operar', activo: 'Opera', inactivo: 'Inactivo', sin_confirmar: 'Sin confirmar email' };
  const PN_TONE = { uid: 'bad', deposito: 'warn', operar: 'mid', activo: 'ok', inactivo: 'off', sin_confirmar: 'off' };
  const pn = { vista: 'dia', fecha: null, data: null, busy: false, timer: 0, filtro: 'todos', q: '', orden: 'volumen' };
  const vol = (n) => (n == null ? '—' : nf.format(Math.round(n)));
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)} %` : '—');
  const dateShort = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Europe/Madrid' }) : '—');
  const ago = (iso) => {
    if (!iso) return '—';
    const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
    return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} d`;
  };
  const who = (s) => s.alias || s.email;
  const pnVisible = () => !$('[data-adm-content]').hidden && (!$('#resumen').hidden || !$('#socios').hidden) && document.visibilityState === 'visible';

  async function loadPanel(force = false) {
    clearTimeout(pn.timer);
    if (!pnVisible()) return;
    // Pedido a mitad de otra carga (p. ej., cambiar a «Semana» al entrar): al acabar, otra vez.
    if (pn.busy) {
      if (force) pn.again = true;
      return;
    }
    if (pn.data) renderPanel();
    if (!force && pn.data && Date.now() - pn.data.at < 30_000) return;
    pn.busy = true;
    document.querySelectorAll('[data-adm-pn-bar]').forEach((b) => b.classList.add('is-loading'));
    const q = new URLSearchParams({ vista: pn.vista, ...(pn.fecha ? { fecha: pn.fecha } : {}) });
    const json = await fetch(`${PN_API}?${q}`, { headers: { Authorization: `Bearer ${store.get()}` } })
      .then((res) => res.json())
      .catch((err) => (logAdm('admin panel', err), { code: 'unavailable' }));
    pn.busy = false;
    document.querySelectorAll('[data-adm-pn-bar]').forEach((b) => b.classList.remove('is-loading'));
    if (expired(json)) return;
    if (pn.again) {
      pn.again = false;
      return loadPanel(true);
    }
    document.querySelectorAll('[data-adm-pn-msg]').forEach((m) => {
      m.hidden = Boolean(json.ok);
      m.textContent = json.ok ? '' : `${ERRORS[json.code] || 'No se ha podido cargar.'} Se reintenta solo.`;
    });
    if (json.ok) {
      pn.data = { ...json.panel, at: Date.now() };
      pn.fecha = json.panel.periodo.fecha;
      renderPanel();
    }
    pn.timer = setTimeout(() => loadPanel(true), PN_EVERY_MS);
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && loadPanel(true));

  const go = (vista, fecha) => {
    pn.vista = vista;
    pn.fecha = fecha;
    loadPanel(true);
  };

  // Barra del periodo: Día · Semana · Mes, ‹ nombre ›, Hoy y una fecha.
  function periodBar() {
    const p = pn.data?.periodo;
    const bar = el('div', 'adm-pn__period');
    const seg = el('div', 'adm-st__seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Periodo');
    for (const [v, name] of PN_VIEWS) {
      const b = el('button', '', name);
      b.type = 'button';
      b.dataset.admPnView = v;
      b.setAttribute('aria-pressed', String(pn.vista === v));
      b.addEventListener('click', () => go(v, pn.fecha));
      seg.append(b);
    }
    const nav = el('div', 'adm-pn__nav');
    const arrow = (txt, label, fecha, key) => {
      const b = el('button', 'adm-pn__arrow', txt);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.dataset.admPn = key;
      b.disabled = !fecha;
      b.addEventListener('click', () => fecha && go(pn.vista, fecha));
      return b;
    };
    const name = el('strong', 'adm-pn__name', p ? p.nombre : '…');
    name.dataset.admPnName = '';
    if (p && p.desde !== p.hasta) name.title = `${p.desde} → ${p.hasta}`;
    nav.append(arrow('‹', 'Periodo anterior', p?.anterior, 'prev'), name, arrow('›', 'Periodo siguiente', p?.siguiente, 'next'));
    const today = el('button', 'btn btn--line adm-pn__today', 'Hoy');
    today.type = 'button';
    today.dataset.admPn = 'hoy';
    today.disabled = !p || (p.desde <= p.hoy && p.hoy <= p.hasta);
    today.addEventListener('click', () => go(pn.vista, null));
    const pick = el('input', 'adm-pn__date');
    pick.type = 'date';
    pick.setAttribute('aria-label', 'Ir a una fecha');
    pick.dataset.admPnDate = '';
    if (p) {
      pick.max = p.hoy;
      pick.value = p.fecha;
    }
    pick.addEventListener('change', () => pick.value && go(pn.vista, pick.value));
    bar.append(seg, nav, today, pick);
    return bar;
  }

  // Gráfico del periodo: volumen de los socios cada día; +N: cuentas nuevas.
  function pnChart(serie) {
    const box = el('div', 'adm-st__chart');
    const hasVol = serie.some((d) => d.volumen > 0);
    const max = Math.max(...serie.map((d) => (hasVol ? d.volumen || 0 : d.paginas)), 1);
    for (const d of serie) {
      const n = hasVol ? d.volumen || 0 : d.paginas;
      const col = el('div', 'adm-st__col');
      col.title = `${shortDay(d.dia)}: ${vol(d.volumen)} de Vol. Trading · ${nf.format(d.cuentas)} cuentas nuevas · ${nf.format(d.paginas)} páginas vistas`;
      const bar = el('span', 'adm-st__colbar');
      bar.style.setProperty('--h', `${Math.max(2, (n / max) * 100)}%`);
      if (d.cuentas) bar.append(el('b', 'adm-st__reg', `+${d.cuentas}`));
      col.append(el('small', 'adm-st__colnum', n ? shortUsd(n) : ''), bar, el('span', 'adm-st__coldate', shortDay(d.dia).replace('.', '')));
      box.append(col);
    }
    const wrap = el('div');
    wrap.append(box, el('p', 'adm-st__legend', `Barras: ${hasVol ? 'Vol. Trading de los socios' : 'páginas vistas'} cada día. +N: cuentas nuevas.`));
    return wrap;
  }

  // Lista corta con enlace a Socios con ese filtro.
  function shortList(rows, empty, cols, filter) {
    if (!rows.length) return el('p', 'adm-st__empty', empty);
    const list = el('ul', 'adm-pn__list');
    for (const r of rows.slice(0, 8)) {
      const li = el('li');
      li.append(el('span', 'adm-pn__who', who(r)), el('span', 'adm-pn__val', cols(r)));
      list.append(li);
    }
    const out = el('div');
    out.append(list);
    if (filter) {
      const more = el('a', 'adm-pn__more', rows.length > 8 ? `Ver los ${rows.length} en Socios →` : 'Ver en Socios →');
      more.href = '#socios';
      more.addEventListener('click', () => (pn.filtro = filter));
      out.append(more);
    }
    return out;
  }

  function funnel(rows) {
    const top = rows[0]?.[1] || 0;
    const list = el('ul', 'adm-st__bars adm-pn__funnel');
    rows.forEach(([name, n], i) => {
      const li = el('li');
      const bar = el('span', 'adm-st__bar');
      bar.style.setProperty('--w', `${Math.max(2, top ? (n / top) * 100 : 0)}%`);
      li.append(el('span', 'adm-st__name', name), el('span', 'adm-st__num', `${nf.format(n)}${i ? ` · ${pct(n, rows[i - 1][1])}` : ''}`), bar);
      list.append(li);
    });
    return list;
  }

  function renderResumen(d) {
    const t = d.totales;
    const e = d.enPeriodo;
    const p = d.periodo;
    const chip = $('[data-adm-pn-chip]');
    chip.hidden = false;
    chip.textContent = `Actualizado ${hour(d.actualizado).slice(0, 5)}`;
    const inP = p.vista === 'dia' ? (p.nombre === 'Hoy' || p.nombre === 'Ayer' ? p.nombre.toLowerCase() : `el ${p.nombre}`) : p.vista === 'semana' ? 'en la semana' : 'en el mes';
    const out = [
      card('Socios ahora', kpis([
        ['Registrados en la web', t.cuentas, `${nf.format(t.confirmados)} confirmados · ${nf.format(t.sinConfirmar)} sin confirmar`],
        ['Con depósito', t.conDeposito, `${pct(t.conDeposito, t.confirmados)} de los confirmados`, 'up'],
        ['Sin depósito', t.sinDeposito, 'hay que animarles', t.sinDeposito ? 'warn' : ''],
        ['Operan', t.operan, `${nf.format(t.sinOperar)} depositaron y no operan`],
        ['UID sin validar', t.uidMal, 'no son referidos tuyos', t.uidMal ? 'warn' : ''],
        ['Vol. Trading total', vol(t.vida), 'de siempre, LBANK y BingX'],
        ['LBANK · BingX', `${nf.format(t.lbank)} · ${nf.format(t.bingx)}`, 'socios confirmados'],
        ['Cashback pendiente', t.cashbackPendiente, 'por aprobar', t.cashbackPendiente ? 'warn' : ''],
      ])),
      card(`${p.nombre}${p.vista === 'dia' ? '' : ` (${shortDay(p.desde)} – ${shortDay(p.hasta)})`}`, kpis([
        ['Cuentas nuevas', e.cuentas, `${nf.format(e.confirmados)} confirmaron el email`, e.cuentas ? 'up' : ''],
        ['Depósitos nuevos', e.depositos, '', e.depositos ? 'up' : ''],
        ['Primeras operaciones', e.primeras, '', e.primeras ? 'up' : ''],
        ['Vol. Trading', vol(e.volumen), d.volumenOk ? `${nf.format(e.operaron || 0)} socios operaron` : 'sin datos de los exchanges'],
        ['Socios que entraron', e.activos, `${nf.format(e.entradas)} entradas a la cuenta`],
        ['Páginas vistas', e.paginas, `${nf.format(e.visitas)} visitas nuevas`],
        ['Solicitudes de cashback', e.cashback],
      ])),
    ];
    if (d.serie.length > 1) out.push(card(`Día a día · ${p.nombre}`, pnChart(d.serie)));
    const two = el('div', 'adm-st__two');
    const top = d.socios.filter((s) => s.volumen > 0).sort((a, b) => b.volumen - a.volumen);
    const noDep = d.socios.filter((s) => s.deposito === false).sort((a, b) => Date.parse(b.alta || 0) - Date.parse(a.alta || 0));
    const nuevos = d.socios.filter((s) => s.nuevo).sort((a, b) => Date.parse(b.alta || 0) - Date.parse(a.alta || 0));
    two.append(
      card('Embudo de socios', funnel(d.embudo)),
      card(`Más volumen ${inP}`, shortList(top, d.volumenOk ? 'Nadie ha operado en este periodo.' : 'Los exchanges aún no han dado el volumen.', (s) => `${vol(s.volumen)}${s.rango ? ` · ${s.rango}` : ''}`, 'volumen')),
      card(`Sin depósito (${noDep.length})`, shortList(noDep, '¡Todos han depositado!', (s) => `alta ${ago(s.alta)}`, 'sin_deposito')),
      card(`Nuevos ${inP} (${nuevos.length})`, shortList(nuevos, 'Nadie nuevo en este periodo.', (s) => `${s.exchange} · ${PN_PHASE[s.fase] || 'Sin revisar'}`, 'nuevos')),
    );
    out.push(two);
    out.push(el('p', 'adm-st__legend', `Días de España. Vol. Trading: futuros de LBANK y BingX, al día cada hora${d.volumenActualizado ? ` (última: ${hour(d.volumenActualizado).slice(0, 5)})` : ''}; BingX, del último año.${d.volumenBingx === false ? ' BingX no ha respondido: sus cifras pueden faltar.' : ''} Depósito y fase: de la última revisión con el exchange.`));
    $('[data-adm-pn-out]').replaceChildren(...out);
  }

  // ---------- Socios: filtros, búsqueda, orden, tabla y CSV ----------

  const SO_FILTERS = [
    ['todos', 'Todos', () => true],
    ['con_deposito', 'Con depósito', (s) => s.deposito === true],
    ['sin_deposito', 'Sin depósito', (s) => s.deposito === false],
    ['operan', 'Operan', (s) => s.fase === 'activo'],
    ['volumen', 'Con volumen', (s) => s.volumen > 0],
    ['uid', 'UID sin validar', (s) => s.fase === 'uid'],
    ['sin_confirmar', 'Sin confirmar', (s) => !s.confirmado],
    ['nuevos', 'Nuevos del periodo', (s) => s.nuevo],
  ];
  const SO_SORT = {
    volumen: (a, b) => (b.volumen || 0) - (a.volumen || 0) || (b.vida || 0) - (a.vida || 0),
    vida: (a, b) => (b.vida || 0) - (a.vida || 0),
    alta: (a, b) => Date.parse(b.alta || 0) - Date.parse(a.alta || 0),
    entrada: (a, b) => Date.parse(b.entrada || 0) - Date.parse(a.entrada || 0),
  };
  function soRows() {
    const d = pn.data;
    if (!d) return [];
    const f = (SO_FILTERS.find(([k]) => k === pn.filtro) || SO_FILTERS[0])[2];
    const q = pn.q.trim().toLowerCase();
    return d.socios
      .filter(f)
      .filter((s) => !q || [s.email, s.alias, s.uid, s.telegram].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort(SO_SORT[pn.orden] || SO_SORT.volumen);
  }

  function renderSocios() {
    const d = pn.data;
    if (!d) return;
    const filters = $('[data-adm-so-filters]');
    filters.replaceChildren(
      ...SO_FILTERS.map(([k, name, f]) => {
        const b = el('button', 'adm-so__chip');
        b.type = 'button';
        b.dataset.admSoFilter = k;
        b.setAttribute('aria-pressed', String(pn.filtro === k));
        b.append(el('span', '', name), el('b', '', nf.format(d.socios.filter(f).length)));
        b.addEventListener('click', () => {
          pn.filtro = k;
          renderSocios();
        });
        return b;
      }),
    );
    $('[data-adm-so-sort]').value = pn.orden;
    const rows = soRows();
    const p = d.periodo;
    $('[data-adm-so-count]').textContent = `${nf.format(rows.length)} de ${nf.format(d.socios.length)} socios · volumen: ${p.nombre.toLowerCase()}`;
    if (!rows.length) return $('[data-adm-so-out]').replaceChildren(el('p', 'adm-st__empty', 'Ningún socio con este filtro.'));
    const t = el('table', 'adm-so__table');
    const head = ['Socio', 'UID', 'Alta', 'Estado', 'Depósito', `Vol. ${p.vista === 'dia' ? p.nombre.toLowerCase() : p.vista === 'semana' ? 'semana' : 'mes'}`, 'Vol. total', 'Rango', 'Entró', 'Cashback'];
    const thead = el('thead');
    const hr = el('tr');
    head.forEach((h) => hr.append(el('th', '', h)));
    thead.append(hr);
    const tbody = el('tbody');
    for (const s of rows) {
      const tr = el('tr');
      const cell = (label, content, cls = '') => {
        const td = el('td', cls);
        td.dataset.label = label;
        if (content instanceof Node) td.append(content);
        else td.textContent = content;
        tr.append(td);
      };
      const name = el('div', 'adm-so__who');
      name.append(el('strong', '', s.alias || s.email));
      if (s.alias) name.append(el('small', '', s.email));
      // Telegram (opcional): enlace para escribirle (solo lo ve el dueño).
      if (s.telegram) {
        const tg = el('a', 'adm-so__tg', s.telegram);
        tg.href = `https://t.me/${s.telegram.slice(1)}`;
        tg.target = '_blank';
        tg.rel = 'noopener';
        name.append(tg);
      }
      cell('Socio', name, 'adm-so__first');
      const id = el('div', 'adm-so__who');
      id.append(el('span', '', s.uid), el('small', '', s.exchange));
      cell('UID', id);
      cell('Alta', dateShort(s.alta));
      cell('Estado', el('span', `adm-so__tag is-${PN_TONE[s.fase] || 'off'}`, PN_PHASE[s.fase] || 'Sin revisar'));
      cell('Depósito', s.deposito == null ? '—' : s.deposito ? 'Sí' : 'No', s.deposito === true ? 'is-yes' : s.deposito === false ? 'is-no' : '');
      cell(head[5], vol(s.volumen), 'adm-so__num');
      cell('Vol. total', vol(s.vida), 'adm-so__num');
      cell('Rango', s.rango || '—');
      cell('Entró', ago(s.entrada));
      cell('Cashback', s.cashback ? CB_STATE[s.cashback] || s.cashback : '—');
      tbody.append(tr);
    }
    t.append(thead, tbody);
    $('[data-adm-so-out]').replaceChildren(scrollable(t));
  }

  // Excel (CSV con «;», como lo abre Excel en español), con lo que se ve.
  function downloadCsv() {
    const d = pn.data;
    if (!d) return;
    const cols = [['Alias', (s) => s.alias || ''], ['Email', (s) => s.email], ['Telegram', (s) => (s.telegram ? `https://t.me/${s.telegram.slice(1)}` : '')], ['UID', (s) => s.uid], ['Exchange', (s) => s.exchange], ['Alta', (s) => (s.alta || '').slice(0, 10)], ['Email confirmado', (s) => (s.confirmado ? 'Sí' : 'No')], ['Estado', (s) => PN_PHASE[s.fase] || 'Sin revisar'], ['Depósito', (s) => (s.deposito == null ? '' : s.deposito ? 'Sí' : 'No')], [`Vol. Trading (${d.periodo.desde} a ${d.periodo.hasta})`, (s) => (s.volumen == null ? '' : String(Math.round(s.volumen)))], ['Vol. Trading total', (s) => (s.vida == null ? '' : String(Math.round(s.vida)))], ['Rango', (s) => s.rango || ''], ['Última entrada', (s) => (s.entrada || '').slice(0, 10)], ['Cashback', (s) => (s.cashback ? CB_STATE[s.cashback] || s.cashback : '')]];
    // Sin fórmulas (=, +, -, @ al principio) y con comillas: seguro al abrirlo.
    const safe = (v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const lines = [cols.map(([h]) => safe(h)).join(';'), ...soRows().map((s) => cols.map(([, f]) => safe(f(s))).join(';'))];
    const blob = new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = `socios-${d.periodo.vista}-${d.periodo.desde}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }

  function renderPanel() {
    const d = pn.data;
    document.querySelectorAll('[data-adm-pn-bar]').forEach((b) => b.replaceChildren(periodBar()));
    if (!d) return;
    const badge = $('[data-adm-side-socios]');
    badge.hidden = false;
    badge.textContent = nf.format(d.totales.cuentas);
    if (!$('#resumen').hidden) renderResumen(d);
    if (!$('#socios').hidden) renderSocios();
  }

  $('[data-adm-so-q]').addEventListener('input', (e) => {
    pn.q = e.currentTarget.value;
    renderSocios();
  });
  $('[data-adm-so-sort]').addEventListener('change', (e) => {
    pn.orden = e.currentTarget.value;
    renderSocios();
  });
  $('[data-adm-so-csv]').addEventListener('click', downloadCsv);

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
      .catch((err) => (logAdm('admin login', err), { code: 'unavailable' }));
    if (json.ok && json.token) {
      store.set(json.token);
      form.elements.password.value = '';
      await load();
    } else showLogin(ERRORS[json.code] || 'No se ha podido entrar. Inténtalo de nuevo.');
    form.classList.remove('is-loading');
  });
  $('[data-adm-cb-filter]').addEventListener('change', renderCashback);
  $('[data-adm-cb-reload]').addEventListener('click', loadCashback);
  $('[data-adm-logout]').addEventListener('click', () => {
    store.set('');
    showLogin('');
  });
  if (store.get()) load();
})();
