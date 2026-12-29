# CLAUDE.md: cómo trabajar en xztraders.com

Guía para Claude. Se carga en cada sesión. Primero las reglas del dueño, luego el mapa del proyecto y la forma de trabajar. El detalle está en `docs/` (índice: `docs/README.md`).

## 1. Reglas del dueño (obligatorias)

**Cómo hablarle**
- Siempre **en español**, **corto y fácil**. Sin tecnicismos: «la web», «el servidor», «la base de datos», «los correos».
- No muestres en el chat emails ni UIDs de socios, ni claves.
- Al acabar un cambio: capturas de pantalla (móvil y escritorio) y la pregunta «¿Lo publico?».
- **Nunca publiques sin un «Publicar», «Sí» o «Publica» del dueño** para ese cambio.

**Datos y secretos**
- El dueño no quiere publicar sus datos personales. Las páginas legales con su identidad siguen sin publicar (rama `legal`).
- El email del dueño está solo en la variable `REPORT_TO` de Netlify. Nunca en el código.
- Nunca pidas ni pegues claves (Supabase, Resend, LBANK, BingX) en el chat. Las pone el dueño en Netlify.
- **No pidas claves de API de LBANK del dueño** ni uses sus capturas de saldo.

**Contenido y marketing**
- Web sencilla, poco texto, marketing sutil. Nada inventado: ni testimonios, ni resultados, ni cifras.
- Cashback: siempre «**10 % de la comisión**», nunca «del volumen». Nunca prometas más de lo que recibe el socio («no podemos fallar»). Cifras aproximadas («≈») y redondeadas a la baja.
- Mantén las frases «No es un pago» y «no es una recomendación de inversión».
- **Quitado para siempre, no lo vuelvas a poner:** torneo, racha, premio por operar, Miedo y codicia, win rate.
- **Ranking:** volvió el 27-12-2026 porque lo pidió el dueño, pero distinto: semanal, de volumen de futuros en LBANK, solo socios de la web, con alias o UID con asteriscos (nunca el UID entero) y animaciones. Premios: solo la etiqueta «Premios en USDT próximamente» que pidió el dueño; no inventes premios ni cifras (`/socios/ranking/`). Las cifras del ranking dicen «**Vol. Trading**», no «USDT» (lo pidió el dueño el 28-12-2026). Debajo de cada alias, su **rango de trader** (Hierro V … Leyenda, `RANKS` en `src/tiers.js`) por el volumen acumulado de siempre; los cortes los aprobó el dueño. Los niveles van **sin «XZ» delante** (Hierro, Plata…) y la web enseña el rango con división (Plata III) en el panel, Mi perfil y el menú.
- **Telegram del socio:** opcional, en el popup del alias y en Mi perfil; se guarda en la base de datos. Oculto: solo lo ven el socio y el dueño (administración). Nunca en el Ranking ni a otros socios.
- **BingX:** «futuros fáciles y transparentes». Nunca lo presentes con copy trading.
- **LBANK sin «Recomendado».** El socio elige el exchange; en el registro no hay ninguno elegido de entrada.
- El marketing largo de los exchanges (imágenes, razones) va **solo en el área privada** (`/socios/exchanges/`), no en la portada.

**Pruebas y registros (logs)** — lo pidió el dueño el 29-12-2026: «cada función, cada servicio, cada js, todo tiene que tener logs y tests… y cada funcionalidad nueva, siempre».
- **Todo lleva pruebas exhaustivas**: cada funcionalidad y cada cambio que pida el dueño, en el mismo commit. Lo normal, los bordes, los fallos de fuera, la seguridad y, si toca la web, un recorrido en el navegador. Sin pruebas no está terminado. Lista y mapa de pruebas: `docs/PRUEBAS.md`.
- **Todo lleva sus registros**, también en el mismo commit: cada fallo queda registrado para saber qué arreglar. En el servidor, `log('info'|'aviso'|'error', 'evento', datos)`; en la web, `logWeb('dónde', err)` (`logAdm` en la administración). Ningún `catch` se traga un fallo: registra, relanza o explica con `// sin log: motivo`. Cada evento nuevo, con su fila en `docs/OPERACIONES.md` («Registros»). Cada archivo nuevo, con sus pruebas. `test/logs-y-pruebas.test.js` lo comprueba y se pone rojo si falta algo.

Más reglas de negocio: `docs/NEGOCIO.md`.

## 2. Qué es

**XZ TRADERS** (xztraders.com): una comunidad de trading. Los socios se registran en **LBANK** o **BingX** con el enlace de referido de XZ TRADERS. Según su depósito y su volumen de futuros, desbloquean herramientas (indicadores, señales, academia, cashback del 10 % de la comisión en LBANK…). El dueño cobra la comisión de afiliado.

| Pieza | Dónde | Notas |
| --- | --- | --- |
| Web (portada + área de socios) | **GitHub Pages**, rama `main` del repo `baezza-git/xztraders.com` | HTML estático + `assets/js/main.js` (vanilla JS) + `assets/css/styles.css` |
| API | **Netlify**, proyecto `xztraders-socios` (siteId `ffc83059-2266-42d5-8b1a-cd6c945e168e`) en `https://xztraders-socios.netlify.app` | `netlify/functions/*.mjs` → `src/*.js`. **No está conectado a git**: se publica a mano |
| Base de datos | **Supabase**, proyecto `ivzcjmunmokzqvjgbwbi` | Tablas `socios`, `estadisticas`, `registros` (y `frescura`, temporal). Esquema en `supabase/socios.sql` |
| Emails | **Resend**, `no-reply@xztraders.com` | Plan gratis: 100 al día |
| Exchanges | API de afiliados de LBANK y de agentes de BingX | Límite LBANK: 5 consultas cada 10 s |

Mapa de archivos y rutas: `docs/ARQUITECTURA.md`.

## 3. Cómo trabajar (siempre igual)

1. Trabaja en la rama **`claude/registro`** (o en la que diga la sesión).
2. Haz el cambio.
3. Si tocas `assets/js/main.js` o `assets/css/styles.css`, ejecuta **`npm run build`**: genera los `.min` que usa la web. El minificador escapa los acentos (`í` → `\xED`), así que busca en `main.js`, no en `main.min.js`.
4. Si cambian el JS o el CSS, **sube la versión** (cache-buster) en todos los HTML. Formato `vAAAAMMDD` + letra: `sed -i 's/v=VIEJA/v=NUEVA/g' $(grep -rl "v=VIEJA" --include=*.html . | grep -v node_modules)`. Versión actual: busca `main.min.js?v=` en `index.html`.
5. **Escribe las pruebas** del cambio (lista en `docs/PRUEBAS.md` §0): en `test/` las del servidor y las reglas de la web; en `test-web/` los recorridos en el navegador. Comprueba que fallan si quitas el cambio.
6. Ejecuta **`npm test`** y **`NODE_PATH=$(npm root -g) npm run test:web`**: todo tiene que pasar. GitHub Actions repite las dos en cada push y comprueba que los `.min` están al día.
7. Mira el cambio en el navegador con Playwright, en móvil y escritorio: sin errores ni desbordes. Cómo: `docs/PRUEBAS.md`.
8. Haz el commit con el trailer de la sesión y súbelo a la rama: `git push -u origin claude/registro`.
9. Manda las capturas y pregunta «¿Lo publico?».
10. **Solo con el sí del dueño**, publica: `docs/PUBLICAR.md`. En resumen:
   - Web: `git fetch -q origin main && git merge-base --is-ancestor origin/main HEAD && git push -q origin claude/registro:main`. Luego espera con curl hasta que salga el cambio (1 o 2 min).
   - Si cambió `src/`, `netlify/` o `netlify.toml`: publica en Netlify (herramienta `netlify-deploy-services-updater`, operación `deploy-site`, y luego el comando `npx @netlify/mcp` que devuelve). Comprueba `GET /api/salud` (ok) y `/api/admin/revenue` sin token (401).
   - Si cambió `supabase/socios.sql`: aplica solo lo nuevo con una migración de Supabase.

## 4. Trampas conocidas

- **CSP estricta** en todas las páginas: nada de `<script>` ni `style=""` en línea. En Playwright, usa `bypassCSP: true` o `el.style.setProperty`.
- Las secciones aparecen con animación (`initReveal`/`xz-enter`): para capturas de página entera, baja por la página antes.
- La web siempre llama a `https://xztraders-socios.netlify.app`. En las pruebas, redirige esas peticiones a la API local con `ctx.route`. En Playwright, la ruta registrada la última se aplica primero.
- Los navegadores automáticos (`navigator.webdriver`) no cuentan visitas ni mandan errores de la web.
- El día de LBANK empieza a las 00:00 de UTC+8 (17:00 o 16:00 en España). El cashback lo paga LBANK al día siguiente a las 10:02 de China: 3:02 en España en invierno, 4:02 en verano (la web lo pone sola con `cbPayClock` y `<span data-cb-hora>`).
- Las páginas `socios/{logros,miedo,premios,reto-10k,torneos,ventajas}/` son **solo redirecciones** de funciones quitadas. No las revivas. (`socios/ranking/` volvió a ser una página de verdad: el ranking semanal.)
- `main.js` arranca según `document.body.dataset.page` (`PAGE`), al final del archivo.
- **GitHub Pages publica todo lo que no excluya `_config.yml`.** Si añades una carpeta o archivo interno en la raíz, añádelo a `exclude` (la prueba de seguridad lo comprueba para `src`, `docs`, `supabase`…).
- No metas datos personales en el código: `test/seguridad.test.js` busca claves y emails personales en todo el repo.
- Con `SUPABASE_URL=mem`, las funciones usan memoria (API local y pruebas).

## 5. Operación diaria y vigilancia

- **Informe diario** por email a las 08:37 (Madrid, invierno).
- **Correos automáticos** según la fase del socio, a las 17:07 y 18:07.
- **Vigilancia cada hora** (`vigilancia-cron`): si algo se cae, email al dueño.
- **Vigilancia de GitHub cada 30 min**: si la web o la API no responden, abre una incidencia «Caída».
- **Revisión diaria de Claude** (tarea programada `trig_0125P9CBCUdrQ2jbsaLiY4e7`, 09:13 de Madrid): solo revisa y avisa.
- Registros: `log(nivel, evento, datos)` de `src/log.js`. **Nunca uses `console.*` en `src/`.** Los errores, avisos y emails quedan además en la tabla `registros` (30 días).
- Todo esto, con lo que hay que hacer en cada caso: `docs/OPERACIONES.md`.

## 6. Pendientes con fecha

Lista viva en `docs/HISTORIAL.md` («Pendientes»). Ahora mismo:
- **Domingo 27-12-2026, desde las 03:00 de Madrid:** el dueño mira «Comprobar el 10 %» en la administración y manda una captura. Con eso se decide cómo evitar pagar dos veces el 10 %.
- **Después del 28-12-2026:** quitar la medición temporal de frescura: `src/frescura.js`, `netlify/functions/frescura-*.mjs`, `test/frescura.test.js` y `drop table public.frescura`.
