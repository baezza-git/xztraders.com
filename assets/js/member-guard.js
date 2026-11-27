/* ==========================================================================
   Páginas de socio (panel, ventajas, indicadores, premios, torneos, beneficios, tradingview, liquidaciones, academia y notificaciones: grupo VIP y señales): sin
   una sesión válida llevan a la portada para entrar con el UID. Va en el
   <head>, sin defer, para que no lleguen a verse.
   ========================================================================== */

(function () {
  var ok = false;
  try {
    var token = localStorage.getItem('xz_socio');
    if (token) {
      var body = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      var data = JSON.parse(decodeURIComponent(escape(atob(body))));
      ok = Boolean(data && data.exp > Date.now());
      if (!ok) localStorage.removeItem('xz_socio');
    }
  } catch (e) {
    ok = false;
  }
  if (!ok) window.location.replace('/#entrar');
})();
