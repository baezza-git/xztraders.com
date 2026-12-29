/* Fondo animado del hero (haces de luz en 3D): se carga cuando la página ya
   está pintada y el navegador está libre, para que three.js (~180 KB) no
   retrase el primer contenido. Mientras tanto se ve el fondo CSS de respaldo.
   Con «ahorro de datos» no se carga. */
const canvas = document.getElementById('beams');
const saveData = navigator.connection?.saveData === true;

if (canvas && !saveData) {
  const load = () => import('./beams-scene.js').catch((err) => console.warn('Beams: no se ha podido cargar', err) /* sin log: adorno opcional, la portada sale igual */);
  const idle = () => (window.requestIdleCallback ? requestIdleCallback(load, { timeout: 2500 }) : setTimeout(load, 300));
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}
