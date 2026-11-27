// Configuración del torneo semanal (antes data/config.json de torneos-lbank).
// Cambiarla aquí y desplegar la API.
// Premios de cada semana (weekRules en lib.js): los de premios_especiales si la
// semana los tiene; antes de premios_desde, premios_anteriores sin mínimo; desde
// premios_desde, premios con volumen_minimo_premio (quien no llega no cobra
// aunque quede entre los primeros: ese premio queda desierto).
export const TOURNAMENT_CONFIG = {
  "titulo": "Torneo Semanal XZ Traders",
  "organizador": "XZ Traders",
  "inicio_torneo": "2026-10-05",
  "zona_horaria": 8,
  "enlace_registro": "https://www.lbank.com/ref/62R2M",
  "codigo_referido": "62R2M",
  "moneda_premio": "USDT",
  "premios": [180, 100, 60, 40, 20],
  "volumen_minimo_premio": 100000,
  "premios_desde": "2026-S47",
  "premios_anteriores": [100, 70, 50, 20, 10],
  "premios_especiales": { "2026-S46": [160, 110, 80, 30, 20] },
  "puestos_visibles": 20,
  "dias_pago_premios": 3,
  "actualizacion_horas": 24,
  "cierre_definitivo": {
    "hora": "09:00",
    "zona": "Europe/Madrid"
  },
  "mostrar_uid_completo": false,
  "api": {
    "tipo_volumen": "futuros",
    "solo_directos": true
  }
};
