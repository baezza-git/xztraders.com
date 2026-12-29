/* ==========================================================================
   Con la sesión abierta, la portada (la página de entrar) lleva directamente
   al panel. Va en el <head> de index.html, sin defer, para que no llegue a
   verse. Si la sesión ha caducado, se borra y se queda en la portada.
   ========================================================================== */

(function () {
  try {
    var token = localStorage.getItem('xz_socio');
    if (!token) return;
    var body = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    var data = JSON.parse(decodeURIComponent(escape(atob(body))));
    if (data && data.exp > Date.now()) window.location.replace('/socios/');
    else localStorage.removeItem('xz_socio');
  } catch (e) {
    // sin log: sin almacenamiento o token raro: se queda en la portada.
  }
})();
