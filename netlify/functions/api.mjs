// Función de Netlify: /api/login, /api/me, /api/mercado/*, /api/academia, /api/logros, /api/cashback, /api/admin/cashback, /api/admin/uid, /api/admin/login y /api/perfil
// (la lógica está en src/handler.js).
import { blobStore } from '../../src/blobs.js';
import { handleApi } from '../../src/handler.js';
import { supabaseStats } from '../../src/estadisticas.js';

// Historial de volumen de cada socio (caché: si falla, se vuelve a pedir a LBANK).
function volumeStore() {
  const store = blobStore('socios-volumen');
  if (!store) return null;
  return {
    get: (key) => store.get(key).catch(() => null /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */),
    set: (key, value) => store.set(key, value).catch(() => {} /* sin log: blobs.js ya lo registra (blobs_lectura_fallo / blobs_escritura_fallo) */),
  };
}

export default (request, context) =>
  handleApi(request, process.env, {
    ip: context.ip,
    store: volumeStore(),
    // Contadores diarios para el informe (src/estadisticas.js).
    stats: supabaseStats(process.env),
    // Límites contra el abuso y resultados recientes por UID (src/limits.js).
    // Consistencia fuerte: todas las instancias ven la misma cuenta.
    limitStore: blobStore('socios-limites', { consistency: 'strong' }),
    // Logros minteados (src/logros.js): consistencia fuerte, para que lo guardado
    // se vea al momento y no se vuelva a mintear al entrar otra vez.
    achievementStore: blobStore('socios-logros', { consistency: 'strong' }),
    // Fotos de perfil (src/perfil.js): una por cuenta, v1/<id>.
    photoStore: blobStore('socios-fotos', { consistency: 'strong' }),
    // Errores, avisos y emails también a public.registros (src/log.js).
    saveLogs: true,
  });

export const config = {
  path: ['/api/login', '/api/registro', '/api/verificar', '/api/reenviar', '/api/olvido', '/api/restablecer', '/api/cambiar-uid', '/api/baja', '/api/visita', '/api/error', '/api/salud', '/api/me', '/api/logros', '/api/mercado/mapa', '/api/mercado/scalping', '/api/mercado/intradia', '/api/mercado/noticias', '/api/mercado/calendario', '/api/mercado/ciclo', '/api/mercado/ballenas', '/api/mercado/velas', '/api/directo', '/api/ranking', '/api/ranking/foto', '/api/academia', '/api/cashback', '/api/admin/cashback', '/api/admin/uid', '/api/admin/login', '/api/admin/estadisticas', '/api/admin/panel', '/api/admin/correos-prueba', '/api/admin/exchange', '/api/admin/kickback', '/api/admin/revenue', '/api/perfil'],
  // Primera barrera, en el CDN de Netlify antes de ejecutar la función:
  // como mucho 120 peticiones por minuto desde la misma IP (los límites finos
  // por IP, UID y cuenta están en el handler: acceso, registro, LBANK…).
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 120 },
};
