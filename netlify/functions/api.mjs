// Función de Netlify: /api/login, /api/me, /api/torneo, /api/mercado/mapa, /api/mercado/scalping, /api/mercado/intradia, /api/academia, /api/admin/torneo, /api/cashback, /api/admin/cashback , /api/admin/uid y /api/admin/login
// (la lógica está en src/handler.js).
import { blobStore, tournamentStore } from '../../src/blobs.js';
import { handleApi } from '../../src/handler.js';
import { supabaseStats } from '../../src/estadisticas.js';
import { jobKey } from '../../src/torneo/job.js';

// Historial de volumen de cada socio (caché: si falla, se vuelve a pedir a LBANK).
function volumeStore() {
  const store = blobStore('socios-volumen');
  if (!store) return null;
  return {
    get: (key) => store.get(key).catch(() => null),
    set: (key, value) => store.set(key, value).catch(() => {}),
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
    // Torneo semanal (src/torneo/): semanas publicadas y estado.
    tournamentStore: tournamentStore(),
    // Logros minteados (src/logros.js): consistencia fuerte, para que lo guardado
    // se vea al momento y no se vuelva a mintear al entrar otra vez.
    achievementStore: blobStore('socios-logros', { consistency: 'strong' }),
    // Botones de la página de administración: lanza la función de fondo del torneo.
    triggerJob: ({ action, force }) =>
      fetch(`${context.site?.url || process.env.URL}/api/torneo-job`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-torneo-key': jobKey(process.env) },
        body: JSON.stringify({ action, force }),
      }),
  });

export const config = {
  path: ['/api/login', '/api/registro', '/api/verificar', '/api/reenviar', '/api/olvido', '/api/restablecer', '/api/cambiar-uid', '/api/baja', '/api/visita', '/api/me', '/api/torneo', '/api/ranking', '/api/logros', '/api/mercado/mapa', '/api/mercado/scalping', '/api/mercado/intradia', '/api/mercado/noticias', '/api/mercado/ciclo', '/api/mercado/miedo', '/api/mercado/ballenas', '/api/academia', '/api/admin/torneo', '/api/cashback', '/api/admin/cashback', '/api/admin/uid', '/api/admin/login'],
  // Primera barrera, en el CDN de Netlify antes de ejecutar la función:
  // como mucho 30 peticiones por minuto desde la misma IP.
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 30 },
};
