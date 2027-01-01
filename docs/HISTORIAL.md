# Historial y pendientes

Lo que se ha hecho y por qué, y lo que queda por hacer. Añade arriba cada cambio publicado, con una línea por cambio.

## Pendientes

| Cuándo | Qué | Notas |
| --- | --- | --- |
| **27-12-2026, desde las 03:00 de Madrid** | El dueño mira «Comprobar el 10 %» (admin) y manda una captura | Con eso se decide cómo evitar pagar dos veces el 10 % (si el código de LBANK ya lo aplica a todos) |
| **Desde el 28-12-2026** | Quitar la medición de frescura | Borrar `src/frescura.js`, `netlify/functions/frescura-cron.mjs` y `frescura-job.mjs`, `test/frescura.test.js`, `supabase/frescura.sql`; `drop table public.frescura`; publicar en Netlify. Antes, mirar las conclusiones (la tarea programada `trig_01FAfCVbQ4ZFmKfSKja2YzkE` las analiza el 26-12) |
| Desde el 28-12-2026 | Comprobar que el informe avisa si la vigilancia no se ejecutó | `VIGILANCIA_DESDE` en `src/informe.js` |

## Tareas programadas de Claude

| Id | Qué |
| --- | --- |
| `trig_0125P9CBCUdrQ2jbsaLiY4e7` | Revisión diaria de fallos, a las 09:13 de Madrid. Solo revisa y avisa. Si hay un arreglo, lo deja en una rama `claude/arreglo-AAAAMMDD` sin publicar |
| `trig_01FAfCVbQ4ZFmKfSKja2YzkE` | Análisis de la medición de frescura (26-12-2026, 20:00 UTC) |

## Cambios publicados (lo más nuevo arriba)

| Fecha | Cambio |
| --- | --- |
| 01-01-2027 | Correo «Cashback aprobado» (lo pidió el dueño): al pulsar «Aprobar» en la administración, el socio recibe un correo con marketing para operar más barato (10 % de la comisión, desde cuándo cuenta, cuándo llega el primer pago, un ejemplo con «≈» y el botón «Operar en LBANK»; sin «lo que operaste antes no cuenta», lo quitó el dueño). El panel dice si el correo salió. También va en «Correos de prueba» con LBANK (`cashbackApprovedEmail` en `src/solicitudes.js`) (v=20270101a) |
| 31-12-2026 | Menú: «Grupo Señales» pasa a llamarse «Grupo Privado» (lo pidió el dueño): menú lateral, «Más» del móvil y el título de arriba de su página (v=20261231a) |
| 31-12-2026 | Gráficos: al cambiar de moneda, la escala de precios vuelve a ajustarse sola (lo avisó el dueño: en Intradía, de BTC a SOL no salían las velas hasta recargar). Pasaba si el socio había movido o estirado la columna de precios: se quedaba con los precios de la moneda anterior. Arreglado en Intradía 1H, Scalping 1MIN, Volume Profile, Fibonacci y EMA 200 (`priceRefit`). Pruebas en `test-web/escala.test.mjs` (v=20261230d) |
| 30-12-2026 | Bonos nuevos de LBANK (los pidió el dueño): Aventura de Navidad (hasta el 12-01-2027), Sorteo de Año Nuevo 2027 (hasta el 5-01-2027) y Carnaval de Earn (hasta el 30-01-2027); fuera el Carnaval de depósitos. La web los pinta desde `BONOS` en `main.js`, dice los días que quedan y los quita sola al terminar. «HOT» en Bonos (menú lateral y «Más» del móvil) mientras haya alguno; fuera la etiqueta «BONUS» (v=20261230c) |
| 30-12-2026 | Menú: «Mercado» pasa a llamarse «Herramientas» (lo pidió el dueño). En el menú lateral es plegable: cerrado de entrada, abierto en sus páginas, y se recuerda lo que elige cada socio (`xz_menu_herramientas`). En el móvil, el botón de abajo y su panel también; la barra de abajo da más sitio a los nombres largos (v=20261230b) |
| 30-12-2026 | «Scalping 1MIN» (antes «Scalping 1min» / «1m» en el móvil) en el menú, el título y la pestaña del navegador (lo pidió el dueño) (v=20261230a) |
| 30-12-2026 | Informe diario: los 6 socios de BingX no salían en el dinero (BingX rechazaba la consulta: «Invalid or expired timestamp»). La firma llevaba la hora del principio del informe y leer a todos tarda minutos; ahora cada consulta firma con la hora de ese momento (`src/dinero.js`, prueba en `test/dinero.test.js`) |
| 29-12-2026 | Arriba, al lado de YouTube (lo pidió el dueño): «✓ LBANK verificado» (o BingX) si la cuenta está verificada; si no, «LBANK sin verificar» (o BingX) en ámbar, que lleva a la verificación del UID del Inicio (/socios/#tareas); en el móvil, solo el nombre del exchange (verde con ✓ o ámbar con !). Se pone solo en «verificado» al verificarse. En móviles pequeños, YouTube solo con su logo (en 320 px, sin YouTube salvo en directo) para que quepa con «Operar» y la foto (v=20261229j) |
| 29-12-2026 | Herramientas de dibujo en los gráficos XZ Scalping e XZ Señales (lo pidió el dueño, «como TradingView»): barra encima del gráfico con cursor, línea de tendencia, horizontal, vertical, rectángulo, Fibonacci, medir (% y velas), pincel y texto; color, deshacer, borrar el elegido (o Supr) y borrar todo. Se quedan en su vela y su precio al mover el gráfico, y se guardan en el navegador del socio por página, moneda y temporalidad. Con el dedo en el móvil. En la pestaña TradingView no sale (el widget trae las suyas) (v=20261229i) |
| 29-12-2026 | Telegram en el informe diario (lo pidió el dueño): junto a cada socio (alias · email · @telegram · exchange UID) en todas las secciones, lista «Telegram de los socios» con enlace para escribirles y columna «Telegram» en el Excel del cashback |
| 29-12-2026 | Telegram del socio (lo pidió el dueño): casilla opcional «Tu Telegram» en el popup del alias y en Mi perfil (@usuario, también vale el enlace t.me). Se guarda en `socios.telegram`; oculto para los demás (no va al Ranking). En la administración → Socios sale con enlace para escribirle, se puede buscar y va en el Excel. Privacidad actualizada (v=20261229h) |
| 29-12-2026 | Calendario: a veces Investing no cargaba (lo dijo el dueño; su protección contra robots lo bloquea con VPN, bloqueadores o algunas redes). Ahora: 3 intentos de 15 s con dirección nueva; si no carga, pasa sola a la «Lista rápida» (nuestro servidor, `/api/mercado/calendario`, de Forex Factory, traducida) y queda en el registro. Pestañas Investing / Lista rápida (si el socio elige la lista, se queda elegida: si Investing le enseña un error, la web no lo puede saber) y botón «↻ Recargar» (v=20261229g) |
| 29-12-2026 | Registros y pruebas en todo (lo pidió el dueño: «cada función, cada servicio, cada js, todo con logs y tests», también lo nuevo). Revisados los 246 `catch` del servidor y la web: los que se tragaban fallos ahora registran (`log`, y en la web `logWeb`/`logAdm` → `web_error` tipo «capturado») o dicen por qué no (`// sin log: motivo`). 41 eventos que faltaban, explicados en OPERACIONES. Pruebas nuevas: `test/logs-y-pruebas.test.js` (lo vigila siempre), `test/scripts.test.js`, `test-web/logs-web.test.mjs`, frescura-job. Regla en CLAUDE.md y PRUEBAS §0 (v=20261229f) |
| 29-12-2026 | Informe diario más completo (lo pidió el dueño): quién de tus socios perdió o ganó dinero operando y las posibles liquidaciones (estimado con el saldo y los depósitos: LBANK y BingX no dan por la API ni pérdidas, ni liquidaciones, ni retiradas; las liquidaciones del mercado de OKX se quitaron, el dueño quiere las de sus socios), depósitos de ayer (💰 los grandes), posibles retiradas, volumen de ayer y precio de BTC, ETH y SOL. En el asunto: depósitos grandes, posibles liquidaciones y cuántos perdieron. Liquidaciones estimadas de ayer, acumuladas del mes y día a día (`v1/informe/liquidaciones`) |
| 29-12-2026 | Administración → «Correos de prueba» (lo pidió el dueño): te manda a tu email (REPORT_TO) un ejemplo de cada correo de rescate, los 12 nuevos o los 24, LBANK o BingX (v=20261229e) |
| 29-12-2026 | Correos de rescate (lo pidió el dueño): 6 por fase en vez de 3. UID erróneo, sin depósito y sin primera operación: 3 nuevos detrás de los de antes (días 12/20/30, 15/22/35, 13/20/30); inactivo: 3 nuevos antes de la despedida (días 0, 7, 14, 21, 30, 45). Urgencia, todo lo que tienen dentro, operar más barato (cashback del 10 % de la comisión, solo LBANK) y el mercado, siempre con el aviso de riesgo. Sin cambios en la web ni en la base de datos |
| 29-12-2026 | Panel de administración con el volumen de los socios de BingX (lo pidió el dueño): `syncBingxVolumes` (src/bingx.js) lo pone al día cada hora tras el ranking; el panel lo suma por día, semana o mes, con su rango (v=20261229d) |
| 29-12-2026 | Administración más completa (lo pidió el dueño): menú en «Tu negocio · Dinero · Herramientas»; «Resumen» (primero) y «Socios», por día, semana o mes (‹ ›, Hoy, fecha): registrados en la web, con y sin depósito, operan, UID sin validar, volumen total y del periodo, embudo, más volumen, sin depósito y nuevos; Socios con filtros, búsqueda, orden y «Descargar Excel». Servidor `/api/admin/panel` (src/panel.js) (v=20261229c) |
| 29-12-2026 | Guía de la primera operación de futuros: en el paso 3 (Inicio y encima de Indicadores, con el depósito hecho y sin operar), «Guía rápida: tu primera operación en 5 pasos» (primero, pasar los USDT de Spot a Futuros) destacada como la del depósito, con el aviso de riesgo y «No es una recomendación de inversión». Lo pidió el dueño (v=20261229b) |
| 28-12-2026 | Depósito pendiente: «La forma más fácil: envía USDT o USDC desde otro exchange», destacado en el paso 2 (Inicio y páginas bloqueadas) con los pasos (dirección, misma red, comisión del envío), y en la tarjeta del siguiente paso. Lo pidió el dueño: a muchos socios les cuesta depositar (v=20261228e) |
| 28-12-2026 | Fuera el «XZ» de los niveles (Hierro, Bronce, Plata…; lo pidió el dueño). En el panel, «Rango Hierro IV» en lugar de «Nivel XZ …» (título y tarjeta) y, en el menú, tu rango (`stats.rango` en la sesión; sin volumen, «Sin rango») (v=20261228d) |
| 28-12-2026 | Rango de trader también en el panel de inicio y en Mi perfil (`profile.rango` y `rango` de `/api/perfil`, por el volumen acumulado de la sesión). Fotos de perfil en el ranking: `/api/ranking` da una clave por foto y la foto se pide con `GET /api/ranking/foto?f=` (con sesión, solo del top) (v=20261228c) |
| 28-12-2026 | Ranking: las cifras dicen «Vol. Trading» en lugar de «USDT». Rango de trader debajo de cada alias (Hierro V … Leyenda, divisiones de la V a la I como en los juegos competitivos), por el volumen de futuros acumulado de siempre; «Tu rango» con lo que falta para el siguiente y «Rangos de trader» con los 10 niveles. El primer nivel se llama ahora XZ HIERRO (antes XZ SOCIO; el id sigue siendo `socio`) (v=20261228b) |
| 28-12-2026 | Popup «Elige tu alias» a quien no tiene alias (una vez cada 24 h, no en Mi perfil, demo ni master), para salir con su nombre en el Ranking. El alias ya no se puede repetir entre socios (sin distinguir mayúsculas): índice `socios_alias_unico` y `alias_taken` (v=20261228a) |
| 27-12-2026 | Ranking semanal nuevo (`/socios/ranking/`, pestaña «Ranking»): volumen de futuros en LBANK desde el lunes, solo socios de la web, con alias o UID con asteriscos. Cuenta atrás con segundos (en rojo el último día), «Premios en USDT próximamente», «tu puesto» con barra de lo que te falta para subir y para el podio, podio con corona y lista. Animaciones de entrada (podio que sube, cifras que cuentan, filas y barras) solo la primera vez y nunca con «reducir movimiento». Se calcula cada hora (`ranking-cron` → `ranking-job`, `/api/ranking`) (v=20261227c) |
| 27-12-2026 | Área de socios: fuera el buscador; arriba, «YouTube» con su logo (al canal) o «EN DIRECTO» en rojo cuando el dueño emite (a ese directo) (`/api/directo`, cada 2 min) (v=20261227b) |
| 27-12-2026 | Registro guiado `/empezar/`: quien vuelve a entrar por el enlace ya no se salta el paso del exchange (antes, en los 7 días siguientes, iba directo al formulario) (v=20261227a) |
| 27-12-2026 | Panel de LBANK: el volumen de ayer ya no desaparece de 17:00 a 17:45 (España, invierno). Medido con la frescura: LBANK tarda unos 45 min en dar el día cerrado. Se usa lo último que se vio de hoy hasta que llega (solo servidor) |
| 26-12-2026 | Cashback (`/socios/cashback/`): línea discreta bajo el subtítulo, «Solo se devuelve cuando operas en futuros en LBANK» (v=20261226k) |
| 26-12-2026 | «Consultar UID»: columna «Le devolvió LBANK», lo que LBANK le ingresó al socio cada día de tu comisión, en verde si llega al 10 % y en rojo con lo que falta. Sin pedir capturas al socio (v=20261226j) |
| 26-12-2026 | Administración, «Consultar UID»: las tablas de futuros día a día y de depósitos caben enteras en el móvil (antes se cortaba la fecha). El campo UID ya no lleva el UID de un socio de ejemplo (v=20261226i) |
| 26-12-2026 | Cashback: la hora del pago pasa de «4:00» a la real de LBANK, las 10:02 de China: «3:02» en invierno y «4:02» en verano, en toda la web (portada, cashback, inicio) y en el cálculo de «pagado / pendiente» (v=20261226h) |
| 26-12-2026 | Volume Profile, Fibonacci y EMA 200: las velas de todas las monedas las pide ahora nuestro servidor (`/api/mercado/velas`), no el navegador del socio a OKX (que en algunos sitios solo dejaba BTC). Si el servidor falla, la web va a OKX como antes. Si no cargan, aviso con la moneda, sin cifras de la anterior, y aviso al servidor («Velas sin cargar» en `web_error`) (v=20261226g) |
| 26-12-2026 | Registro guiado al detalle: cada paso por exchange (LBANK/BingX), qué exchange eligen, si abren el enlace o no, los errores del formulario, los que vuelven y los que confirman el email. En el informe diario (con «dónde se queda más gente») y en la administración (con los 7 días) (v=20261226f) |
| 26-12-2026 | Informe: el aviso «N socios llevan más de 2 días sin revisar» ya no cuenta a los que se apuntaron después de la revisión de las 17:07 (contaban desde el primer día) |
| 26-12-2026 | Regla «todo con pruebas» (CLAUDE.md y `docs/PRUEBAS.md`). Pruebas nuevas: funciones de Netlify, fallos de LBANK/BingX, la web y las reglas de contenido (`test/web.test.js`) y 68 en el navegador (`test-web/`, `npm run test:web`, también en GitHub Actions). Arreglo: los correos automáticos se cortan tras 5 fallos **seguidos** del exchange (antes, 5 en total) (v=20261226d) |
| 26-12-2026 | `docs/` y `supabase/` se publicaban en xztraders.com (sin secretos): ahora `_config.yml` los excluye, junto con `CLAUDE.md` y `.github`, y hay una prueba |
| 26-12-2026 | Documentación para Claude: `CLAUDE.md` y `docs/` (arquitectura, publicar, pruebas, negocio, historial) y `scripts/api-local.mjs` |
| 26-12-2026 | Registros completos (`log()` en todo el servidor, cada petición, cada email, errores de la web en `/api/error`, tabla `registros`), `/api/salud`, vigilancia cada hora con email, vigilancia de GitHub cada 30 min, cabeceras de seguridad, pruebas de seguridad y CI (v=20261226c) |
| 26-12-2026 | Inicio: la tarjeta de cashback, lo primero (v=20261226b) |
| 26-12-2026 | Área de socios con menos texto (v=20261226a) |
| 26-12-2026 | Registro sin «Recomendado» ni exchange elegido de entrada; BingX sin copy trading (v=20261225f) |
| 26-12-2026 | Portada con un 42 % menos de palabras |
| 25-12-2026 | Exchanges con marketing, solo en el área privada (v=20261225e) |
| 25-12-2026 | Revenue en admin: comisión que te pagan, de hoy y del mes (v=20261225b–d). El dueño comprobó que «cuadran bien» |
| 25-12-2026 | Registro en 3 pasos y aviso de que hay que abrir cuenta nueva con el enlace |
| 25-12-2026 | Exchanges (portada y socios), registros de los exchanges en admin |
| 25-12-2026 | Cashback: fuera el «próximamente»; se recalca que es el 10 % de la comisión |
| 25-12-2026 | «Comprobar el 10 %» en admin (`src/kickback.js`) |
| 25-12-2026 | Informe diario en una función de fondo (antes llegaba dos veces) |
| 24-12-2026 | Admin: estadísticas en directo, equipo en el exchange, Consultar UID, acceso con la cuenta master |
| 24-12-2026 | Fuera el torneo, la racha, el premio por operar, el ranking y Miedo y codicia |
| 24-12-2026 | Mi perfil (alias, foto y contraseña) |
| 24-12-2026 | Cashback por solicitud (botón, aprobación en admin y Excel diario), siempre a la baja |
| 24-12-2026 | Registro guiado `/empezar/` con el embudo medido |
| 23-12-2026 | Informe diario, contadores, emails automáticos por fase, app web, navegación instantánea, web más rápida (`.min`) |
| 23-12-2026 | Cuentas con email y contraseña (Supabase + Resend) y política de privacidad |

Para más detalle: `git log --format="%ad %s" --date=short`.
