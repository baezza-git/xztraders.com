/* Registros (logs) de las funciones de Netlify: una línea JSON por suceso,
   con «nivel» y «evento», para buscarlos en Netlify (Logs → Functions →
   buscar p. ej. "evento":"correos_fin"). Nunca se registran emails,
   contraseñas ni tokens: solo ids de cuenta, códigos y números. */
export function log(nivel, evento, datos = {}) {
  const line = JSON.stringify({ nivel, evento, ...datos });
  if (nivel === 'error') console.error(line);
  else if (nivel === 'aviso') console.warn(line);
  else console.log(line);
}
