/* ==========================================================================
   Administración (/socios/admin/): solicitudes de cashback (aprobar o
   rechazar) y Consultar UID (volumen, comisión y depósitos). Se entra con el email y la contraseña de la cuenta master
   (POST /api/admin/login); la sesión (8 horas) se guarda solo en esta pestaña.
   ========================================================================== */

(() => {
  const BASE = 'https://xztraders-socios.netlify.app/api/admin';
  const LOGIN_API = `${BASE}/login`;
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
    const json = await cbApi().catch(() => ({ code: 'unavailable' }));
    if (!json.ok) {
      if (json.code === 'no_session') store.set('');
      showLogin(ERRORS[json.code] || 'No se ha podido cargar. Inténtalo de nuevo.');
      return false;
    }
    $('[data-adm-login]').hidden = true;
    $('[data-adm-content]').hidden = false;
    showCashback(json);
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
    const json = await cbApi().catch(() => ({}));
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

  const UID_API = `${BASE}/uid`;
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
  $('[data-adm-cb-filter]').addEventListener('change', renderCashback);
  $('[data-adm-cb-reload]').addEventListener('click', loadCashback);
  $('[data-adm-logout]').addEventListener('click', () => {
    store.set('');
    showLogin('');
  });
  if (store.get()) load();
})();
