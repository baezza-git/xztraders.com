/* ==========================================================================
   Academia XZ TRADERS: módulos con sus clases en vídeo de YouTube.
   Solo los socios con sesión reciben esta lista (GET /api/academia), así los
   enlaces de los vídeos no están en el código público de la web.

   Los vídeos tienen que estar en YouTube como «Ocultos» (no «Privados»): los
   privados no se pueden ver insertados en otra web.

   Formato:
   {
     id: 'primeros-pasos',            // sin espacios ni tildes
     titulo: 'Primeros pasos',
     descripcion: 'Lo básico para empezar a operar futuros en LBANK.',
     clases: [
       {
         id: 'que-es-un-futuro',      // único en toda la academia
         titulo: '¿Qué es un futuro?',
         descripcion: 'Qué es un contrato de futuros y cómo se gana y se pierde.',
         youtube: 'dQw4w9WgXcQ',      // el ID del vídeo (lo que va tras «v=» o «youtu.be/»)
         duracion: '12:34',
       },
     ],
   }
   ========================================================================== */

export const ACADEMIA = [
  {
    id: 'formacion',
    titulo: 'Formación XZ TRADERS',
    descripcion: 'La formación de XZ TRADERS, capítulo a capítulo.',
    clases: [
      {
        id: 'introduccion',
        titulo: 'Introducción a la Formación de XZ TRADERS',
        descripcion: 'Empieza aquí: la bienvenida a la formación de XZ TRADERS.',
        youtube: 'htSv8wdtvSk',
      },
      {
        id: 'analisis-tradingview',
        titulo: 'Análisis en TradingView',
        descripcion: 'Cómo analizar el gráfico en TradingView.',
        youtube: 'uF7UbG9czMQ',
      },
      {
        id: 'patrones-tecnicos',
        titulo: 'Patrones Técnicos',
        descripcion: 'Los patrones técnicos del gráfico y cómo usarlos.',
        youtube: '8wwK9dOlQy8',
      },
    ],
  },
];

// ID de YouTube válido (11 caracteres): lo que no lo es no se envía.
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

// Lista para la web: solo las clases con un vídeo válido.
export function academiaForMembers(modules = ACADEMIA) {
  return modules
    .map((m) => ({
      id: m.id,
      titulo: m.titulo,
      descripcion: m.descripcion || '',
      clases: (m.clases || []).filter((c) => YT_ID.test(String(c.youtube || ''))).map((c) => ({ id: c.id, titulo: c.titulo, descripcion: c.descripcion || '', youtube: c.youtube, duracion: c.duracion || '' })),
    }))
    .filter((m) => m.clases.length);
}
