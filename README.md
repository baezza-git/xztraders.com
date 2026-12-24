# xztraders.com

Web de **XZ TRADERS**: la portada pública (xztraders.com) y el área de socios (xztraders.com/socios/). Antes estaba en socios.xztraders.com, que ahora solo redirige aquí (repositorio `socios.xztraders.com`).

Área de socios de **XZ TRADERS**. El usuario entra con su UID de LBANK y, según su **volumen de trading mensual en futuros**, desbloquea ventajas: grupo VIP, indicadores, mentoría con Baezza…

Diseño de XZ TRADERS (negro, platino y violeta, tarjeta 3D en el hero) y misma forma de comprobar el UID que indicador.xztraders.com.

Dos piezas:

- **Web**: estática, publicada en **GitHub Pages** con el dominio `xztraders.com`. La portada (pública, de venta) es `index.html`; el área de socios está en `socios/` (Inicio en `socios/index.html` y cada pestaña en `socios/<pestaña>/`, como `socios/ranking/`). `assets/` es común.
- **API** (`netlify/functions/`, `src/`): función de **Netlify** en `https://xztraders-socios.netlify.app`. Llama a la API de afiliados de LBANK, porque su clave no puede estar en la página.

## Niveles y objetivos del mes

Todo se calcula con el **volumen de trading en futuros** en LBANK (el spot no cuenta).

**1. Nivel de socio.** Por el volumen **acumulado** desde el registro en LBANK: no baja nunca. Da las ventajas de nivel (mentoría, Grupo Privado, WhatsApp, viaje).

**Indicadores.** Los 8 indicadores de TradingView (`category: 'indicador'` en `BENEFITS`) son de todos los socios, de LBANK o BingX, con el depósito mínimo y su primera operación de futuros (volumen acumulado > 0), sea cual sea su nivel. Con el depósito y sin operar salen con `needsTrade`; sin el depósito, con `needsDeposit`.

| Nivel       | Volumen acumulado (USDT)     | Desbloquea                             |
| ----------- | ---------------------------- | -------------------------------------- |
| XZ SOCIO    | 0 (registrado con el enlace) | Grupo VIP de XZ TRADERS, Indicador JAPONÉS (el de la estrategia, `/socios/estrategia/`), Bandas de Bollinger XZ TRADERS y Fibonacci XZ TRADERS |
| XZ BRONCE   | 100.000                      | Oscilador XZ TRADERS                   |
| XZ PLATA    | 1.000.000                    | Soportes y Resistencias XZ TRADERS     |
| XZ ORO      | 2.500.000                    | Volume Profile XZ TRADERS              |
| XZ ESMERALDA | 10.000.000                  | Mapa de liquidaciones (XZ TRADERS Heatmap, TradingView) |
| XZ PLATINO  | 50.000.000                    | Señales XZ TRADERS                     |
| XZ DIAMANTE | 100.000.000                   | Mentoría 1 a 1 con Baezza              |
| XZ ÉLITE    | 250.000.000                   | Grupo Privado                          |
| XZ MAESTRO  | 500.000.000                   | WhatsApp de Baezza                     |
| XZ LEYENDA  | 1.000.000.000                  | Viaje con Baezza                       |

**Cuenta de demostración.** El UID `PACOMASTER` entra sin LBANK con datos de ejemplo en el nivel más alto (`src/demo.js`): no sale en el torneo y no recibe los enlaces de las ventajas.

**Reto semanal «7 días operando».** Cada semana del torneo (lunes a domingo, hora de LBANK) es un reto nuevo desde la 2026-S47: lo completa quien opera los 7 días con al menos 20.000 USDT de volumen de futuros cada día, y el lunes, con el cierre del torneo, los 20 con más volumen esa semana cobran 10 USDT (`RETO`, `retoWeek` y `retoWinners` en `src/reto.js`). El progreso de cada socio (día a día: hecho, fallado o pendiente) va en `stats.reto` / `profile.reto` (la web de socios ya no lo enseña). Los ganadores de cada semana se guardan en Blobs (`v1/reto/<semana>`): `/socios/admin/` y «Pagos de la semana» los enseñan con los UID completos; `/api/torneo` con los UID ocultos.

**BingX.** También se puede ser socio con BingX ([enlace de registro](https://bingxdao.com/partner/baezza/), `LINKS.bingx`): la portada tiene su sección y el acceso, un selector LBANK / BingX. Un socio de BingX (`stats.exchange = 'bingx'` en la sesión; `exchangeOf`, `EXCHANGES` en `src/tiers.js`) tiene todos los indicadores (con depósito y primera operación), más el gráfico, el mapa y la academia; los premios en USDT, el torneo, el reto, el grupo VIP y el resto de ventajas salen bloqueados (`lbankOnly`, `profile.prizes = false`; en la web, `LBANK_ONLY_PAGES`, `pageLocked` y `[data-lbank-only]`), y los botones de operar y depositar van a BingX. El UID se comprueba con la API de agentes de BingX (`src/bingx.js`, claves `BINGX_API_KEY` y `BINGX_API_SECRET` en Netlify): `inviteRelationCheck` (invitado, invitación directa, saldo), el volumen de futuros día a día de `commissionDataList` (`swapTradingVolume`, tramos de 30 días, hasta un año atrás: el nivel de un socio de BingX cuenta su último año) y, si el saldo no llega a 100 USDT, los depósitos de USDT de `depositDetailList`. Sin esas claves, `/api/login` con `exchange: 'bingx'` responde `bingx_pending` («El acceso con BingX llega muy pronto»).

**Grupo VIP y señales** (`/socios/notificaciones/`). Para entrar al grupo VIP y para recibir las señales son los mismos pasos en el bot [@xztraders_aibot](https://t.me/xztraders_aibot): copiar el UID (botón que lo copia entero; en pantalla sale oculto como en el resto de la web), abrir el bot y enviárselo. El alta la hace el bot; la web solo explica cómo. Todos los botones de «Grupo VIP» llevan aquí (`VIP_PAGE` en `main.js`). En el menú, una sola entrada en Comunidad; sin depósito, bloqueada. A los socios de BingX les avisa de que el grupo VIP es para socios de LBANK.

**Menú.** En escritorio, menú lateral por grupos (`SIDE_GROUPS` en `main.js`). En móvil y tableta, abajo, 5 botones grandes (Inicio, Logros, Operar en el centro (Torneo si `TOURNAMENT_ON`), Gráfico y Menú: `MOBILE_BAR`); «Menú» abre un panel desde abajo con todas las secciones en cuadros de tres en tres (`MOBILE_GROUPS`: Ganar, Trading, Tu cuenta) más Comunidad, el UID, el nivel, «Operar en LBANK» y Salir. Si añades una página de socio, ponla en `MEMBER_TABS`, `SIDE_GROUPS` y `MOBILE_GROUPS`.

**TradingView** (`/socios/tradingview/`). Dos modos (`initTradingView` en `main.js`):
- **XZ Scalping** (el de entrada, siempre en 1 minuto; también 5m): el indicador «XZ TRADERS <スキャ> Scalping 1m/5m» traducido de Pine Script a `src/scalping.js` con sus valores por defecto (banda EMA 9/21, ATR 14; L–V tendencia y S–D reversión en hora de Madrid; TP/SL a ±12 % de ROE con 52x; una operación a la vez). Se calcula en la API (`GET /api/mercado/scalping?moneda=BTC&tf=1`, con sesión y depósito mínimo; velas en memoria 10 s en 1m y 30 s en 5m): la lógica no está en la web, que solo recibe velas, EMAs, cruces, las 5 últimas operaciones y el resumen. Velas de futuros perpetuos de OKX (LBANK no publica las de sus futuros). Se pinta con TradingView Lightweight Charts 5.3.0 (`assets/vendor/`, Apache 2.0, con su logo de atribución: el hash de su `<style>` está en la CSP de la página) y se actualiza cada 15 s (1m) o 30 s (5m) con la pestaña a la vista. `test/scalping.test.js` comprueba con 1.200 velas reales (`test/fixtures/okx-btc-1m.json`) que da las mismas señales que el indicador original en TradingView. Si cambia el indicador, cambia `src/scalping.js` y vuelve a comparar.
- **TradingView**: el gráfico oficial («Advanced Chart») con los futuros perpetuos de LBANK (`LBANK:BTCUSDT.P`…), en un iframe de `www.tradingview-widget.com` (`frame-src` en la CSP): sin el script de TradingView en la página, que podría leer la sesión del socio. Moneda y temporalidad se guardan en el navegador (`xz_tv`).

**Intradía 1H** (`/socios/intradia/`). La misma página que Scalping 1min (`initTradingView`, con `IS_INTRADIA` en `main.js`), pero con el indicador «XZ TRADERS <> Señales» en velas de 1 hora, traducido a `src/intradia.js`: ZLMA 15 que cruza la EMA 15, con cierre al otro lado de la EMA 30, RSI 14 por encima o por debajo de 50, ZLMA a favor y volumen > 1,1 × su media de 20. TP1 = SL = 1,5 ATR 14 y TP2 al doble; caja de 18 velas con la entrada y los precios, ✔ / ✖ según toque antes el TP1 o el SL y ✔ en el TP2. Fibonacci, fases y supertendencia vienen apagados en el script y no se dibujan. Se calcula en la API (`GET /api/mercado/intradia?moneda=BTC&tf=60`, con sesión y depósito mínimo; velas de OKX en memoria un minuto). `test/intradia.test.js` comprueba con 1.200 velas reales (`test/fixtures/okx-btc-1h.json`) que da las mismas señales que el script en TradingView. En el menú, en «Operar».

**Liquidaciones** (`/socios/liquidaciones/`). Arriba, el mapa de calor de liquidaciones estimadas, como el de Coinglass (`src/heatmap.js`, `GET /api/mercado/mapa?moneda=BTC&rango=24h`, solo con sesión, en memoria un minuto): con las velas y el interés abierto de OKX, cada posición nueva se reparte entre apalancamientos de 10x a 100x y su precio de liquidación queda «caliente» hasta que el precio lo toca; la API da la rejilla tiempo × precio (0–255 en base64), las velas, los niveles clave y el resumen, y la página lo pinta sobre Lightweight Charts (`HeatPrimitive` en `main.js`): se puede ampliar y mover como los demás gráficos. Debajo, las liquidaciones reales en directo, directamente de la API pública de OKX desde el navegador (REST para la última hora y WebSocket en directo).

**Indicadores** (`/socios/indicadores/`). Los indicadores de TradingView (`category: 'indicador'` en `BENEFITS` de `src/tiers.js`): los que el socio ya tiene, con su botón para abrirlos, y los demás bloqueados con el nivel que los desbloquea y el volumen que le falta. Sale de `profile.benefits` de `/api/me`, así que los enlaces solo llegan desbloqueados. Ventajas sigue igual.

**Academia** (`/socios/academia/`). Clases en vídeo de YouTube por módulos. La lista está en `src/academia.js` (`ACADEMIA`: módulos con `id`, `titulo`, `descripcion` y `clases` con `id`, `titulo`, `descripcion`, `youtube` = ID del vídeo y `duracion`) y solo llega a los socios con sesión (`GET /api/academia`), así los enlaces no están en el código público. Los vídeos tienen que estar en YouTube como «Ocultos» (los «Privados» no se pueden insertar); se ven con `youtube-nocookie.com` (`frame-src` en la CSP de `academia/index.html`). Las clases vistas y la última abierta se guardan en el navegador del socio (`xz_academia:<UID>`). Sin clases, la página dice que la academia se está preparando. Al cambiar `ACADEMIA` hay que volver a publicar la API en Netlify.

**Ciclo de Bitcoin** (`/socios/ciclo/`, `src/ciclo.js`, `GET /api/mercado/ciclo`, solo con sesión y depósito, en memoria una hora). Precio diario de BTC/USD de Bitstamp desde 2011 (`src/data/btc-diario.js`, generado; los días que faltan se traen en directo) y la altura de bloque de mempool.space para estimar el próximo halving (bloque 1.050.000, a 10 minutos por bloque). Cada ciclo empieza en un halving: techo = máximo de los 900 días siguientes; suelo = mínimo hasta el siguiente halving. Fases: alcista (halving → techo), bajista (techo → suelo) y lateral (suelo → halving). Con las duraciones de los ciclos cerrados (mínimo, media y máximo) se proyectan la ventana del suelo, el próximo halving y la ventana del próximo techo; los escenarios de precio del suelo salen de las caídas anteriores (la media y su tendencia). El techo se da por bueno a los 90 días si el precio está un 30 % por debajo; el suelo, a los 120 días sin perderlo. El gráfico es Lightweight Charts en escala logarítmica, con las fases pintadas por `CyclePrimitive` en `main.js`.

**Miedo y codicia** (`/socios/miedo/`, `src/miedo.js`, `GET /api/mercado/miedo`, solo con sesión y depósito, en memoria 30 minutos). El índice de miedo y codicia de alternative.me (un valor al día desde febrero de 2018; zonas con sus cortes: 0–25 miedo extremo, 26–46 miedo, 47–54 neutral, 55–75 codicia, 76–100 codicia extrema): hoy, ayer, hace una semana y un mes, máximo, mínimo y media del último año, y qué hizo BTC 30 y 90 días después de cada zona (media y % de veces que subió, con el precio diario de `src/data/btc-diario.js` + Bitstamp). Gráfico del índice (0–100, a la izquierda) con BTC (logarítmico, a la derecha).

**Volume Profile anclado** (`/socios/volumen/`, `initVolumeProfile` en `main.js`, solo con depósito). Velas de futuros perpetuos de OKX pedidas desde el navegador (hasta ~600; volumen en USDT) para BTC, ETH, SOL, XRP y DOGE en 5m, 15m, 1h, 4h y 1D. Desde la vela del ancla (botones Hoy, Semana, Mes, Máximo y Mínimo de las últimas 200 velas, o pulsando una vela; si el periodo acaba de empezar, el anterior) el volumen de cada vela se reparte entre los 70 niveles de precio que toca: POC = el nivel con más volumen; área de valor = el 70 % del volumen alrededor del POC (VAH y VAL). Lo pinta `VpPrimitive` sobre Lightweight Charts.

**Fibonacci** (`/socios/fibonacci/`, `initFibonacci` en `main.js`, solo con depósito). El indicador «XZ TRADERS <> Fibonacci» de TradingView (Pine v6) traducido a JS (`fibCompute`): en la última vela, máximo y mínimo de las últimas N velas (150 por defecto); si el máximo es más reciente, impulso alcista y los niveles se miden desde arriba. Niveles 0 · 0,236 · 0,382 · 0,5 · 0,618 · 0,65 · 0,786 · 1 (y 1,272 / 1,618 con «Extensiones»), con los colores del Pine, la zona dorada 0,618–0,65, las líneas extendidas N velas a la derecha y la línea punteada del mínimo al máximo (`FibPrimitive`). Mismas velas de OKX que el Volume Profile (`vpFetch`), de 1m a 1D, y las 36 monedas.

**EMA 200** (`/socios/ema/`, `initEma` en `main.js`, solo con depósito). Velas de OKX (`vpFetch`, ~1.200 al cargar para que la EMA coincida con la de TradingView; después solo las últimas, cada 30 s) y la EMA de 200 cierres en dorado (`emaOf`: arranca con la media simple, como TradingView). Al lado: tendencia (precio por encima o por debajo), distancia, pendiente de las últimas 10 velas y último cruce. Las 36 monedas, de 1m a 1D, con pantalla completa.

**Ranking**: retirado del área de socios (`/socios/ranking/` lleva al Inicio). El servidor sigue teniendo `GET /api/ranking`, sin uso en la web.

**Logros**: retirados. La página `/socios/logros/` lleva al Inicio de socios y no sale en el menú; `src/logros.js` y `GET /api/logros` siguen en el servidor, sin uso, con los logros ya guardados.

**Ballenas** (`/socios/ballenas/`, solo con depósito). Qué hacen las ballenas de BTC al momento, con datos públicos. El navegador escucha los websockets de OKX (perpetuo BTC-USDT-SWAP y spot), Binance (futuros y spot, `aggTrade`) y Coinbase (`matches`), junta las ejecuciones de una misma orden y enseña las de 100K $ o más (filtro de 100K a 1M) como compra o venta. Con ellas da el veredicto de los últimos 5, 15 o 60 minutos (≥ 58 % compras «Comprando», ≤ 42 % «Vendiendo»), la barra de presión, y un gráfico por minuto de compras menos ventas con el precio. La última hora se guarda en el navegador (`xz_ballenas`). Además: los top traders de OKX (`src/ballenas.js`, `GET /api/mercado/ballenas`, en memoria 2 minutos: % en largo por dinero y por cuentas y cambio en 1 h), los muros del libro de órdenes de OKX (perpetuo + spot, por tramos de 50 $) y las transferencias on-chain de 100 BTC o más sin confirmar (blockchain.info). Ninguna API dice quién es la ballena, y una transferencia on-chain no dice si compra o vende.

**Torneo en el área de socios: desactivado** (`TOURNAMENT_ON = false` en `main.js`): sin pestaña Torneo ni «Gana dinero real», y `/socios/torneos/` lleva a Inicio. El torneo sigue calculándose y pagándose desde `/socios/admin/`. Con `true` vuelve todo lo de abajo. **Gana dinero real** (`initMoney` en `main.js`, solo socios de LBANK). El torneo se anuncia en toda el área de socios con datos reales de `/api/torneo` (resumen guardado 5 minutos en `sessionStorage`, `xz_money`): en el menú, el grupo «💰 Gana dinero real» (Torneo con el bote de la semana y Bonos), una tarjeta abajo del menú lateral con el bote y la cuenta atrás, y «Torneo» con una moneda en la barra del móvil; en Inicio, una tarjeta grande (bote, premios por puesto, cuenta atrás, el puesto del socio y lo ya pagado a socios); en cada sección, una franja arriba con el bote y lo que le falta al socio (sin depósito, la franja lleva a depositar); y en Torneo, lo ya pagado bajo el título. Lo pagado se suma de las semanas cerradas (`premio` de cada puesto).

**Depósito mínimo: 100 USDT.** Sin 100 USDT depositados en LBANK todo sale bloqueado (`MIN_DEPOSIT` y `depositLocked` en `src/tiers.js`): las ventajas (también el grupo VIP) e indicadores, con candado y sin enlaces (la API no los manda); `/api/academia` y `/api/mercado/mapa` responden `no_deposit`; la web pone un candado en el menú y en Ranking, Logros, Liquidaciones y Academia enseña solo el aviso para depositar (`applyDepositGate` en `main.js`, con el estado del token de la sesión). Inicio y Bonos siguen abiertos. LBANK no cuenta igual todos los tipos de depósito (lo recibido por transferencia interna no sale como depósito), así que vale cualquiera de estas señales (`depositStatus` en `src/member.js`): saldo spot + futuros de `user/info` (`currencyTotalFeeAmt` + `contractTotalFeeAmt`) de 100 USDT o más; `totalDeposit` de `/money/net/deposit/total` (USDT desde el registro, sin restar retiradas; se actualiza con retraso) de 100 o más, o los depósitos de USDT completados en los últimos 7 días en `/money/detail/list` (al momento). Operar no basta. Una vez confirmado se guarda en Blobs (`v2/deposit/<UID>`); si no llega, las consultas no se repiten en 10 minutos salvo que `user/info` diga que hoy ha depositado, y si LBANK falla no se bloquea a nadie por el fallo.

**Tareas de Inicio** (`profile.tasks`, `buildTasks` en `src/tiers.js`; `renderTasks` en `main.js`): de una en una, la de ahora destacada con su botón y las siguientes con candado: depositar 100 USDT (con lo que lleva y la [guía de LBANK](https://www.lbank.com/es/support/articles/34194005185305)), primera operación de futuros, XZ BRONCE y XZ PLATA. Con todas hechas, la sección desaparece.

**2. Objetivos del mes.** Por el volumen del mes natural (calendario de LBANK, UTC+8). El premio se paga en USDT en la cuenta de LBANK del socio, en los primeros días del mes siguiente. Solo se paga el objetivo más alto alcanzado (no se suman) y el día 1 se empieza de cero. El panel y Recompensas enseñan el siguiente premio y lo que falta.

| Volumen del mes (USDT) | Premio     |
| ---------------------- | ---------- |
| 5.000.000              | 100 USDT   |
| 15.000.000             | 300 USDT   |
| 30.000.000             | 600 USDT   |
| 50.000.000             | 1.500 USDT |
| 100.000.000            | 2.500 USDT |

La web no paga nada sola: el pago se hace a mano. Para saber a quién pagar, entra en el panel con su UID (o mira el volumen del mes en el panel de afiliado de LBANK).

Ejemplo que se usa en toda la web: 100 USDT a 52x = posición de 5.200 USDT; al abrir y cerrar, 10.400 USDT de volumen (`EXAMPLE_TRADE`).

Para cambiarlos:

- Niveles, ventajas, objetivos y ejemplo: `src/tiers.js` (`TIERS`, `BENEFITS`, `MONTHLY_GOALS`, `EXAMPLE_TRADE`).
- La portada (`index.html`) repite los niveles en "Niveles" y los premios (hitos del mes, torneo y reto, con `data-goal`, `data-tour-*` y `data-reto-*`). Los tests fallan si los mínimos o los premios no coinciden con `src/tiers.js`, `src/torneo/config.js` y `src/reto.js`. Lo del panel sale de la API; los textos de la portada hay que cambiarlos a mano.
- Frase de cada nivel en el dashboard: `TIER_LEADS` en `assets/js/main.js`.
- Medallas de cada nivel: símbolo `#medal` y degradados `metal-<nivel>` en el HTML; colores en `.medal--<nivel>` de `assets/css/styles.css`.
- Iconos de cada ventaja en el panel: `PERK_ICONS` en `assets/js/main.js`.

## Estructura

```
index.html                 Portada (pública) de venta: «Te pagamos por operar» y la estrategia exclusiva de scalping japonés (sección #estrategia, imagen assets/img/scalping-japones.webp: el indicador XZ Scalping sobre las velas reales de BTC de test/fixtures, una operación cerrada en TP). Lo primero, registrarse en LBANK con el enlace de XZ TRADERS (LINKS.lbank); cómo empezar en 3 pasos, premios (mes, torneo, reto), herramientas, niveles y FAQ. «Acceso socios» (arriba) y /#entrar abren el acceso con el UID en una ventana. Si el UID no está registrado, el aviso lleva a registrarse en LBANK
socios/index.html          Inicio (/socios/): nivel y tarjeta de socio, tareas, tus herramientas y el grupo VIP (sin premios)
socios/ventajas/index.html Ya no existe: redirige a /socios/indicadores/ (enlaces antiguos)
socios/premios/index.html  Redirección a /socios/ (la pestaña Premios se quitó del menú y los premios ya no salen en la web de socios)
socios/admin/index.html    Administración del torneo (/socios/admin/): estado, pagos e imágenes para redes
socios/torneos/index.html  Torneo (/socios/torneos/, privado): premios y cuenta atrás, tu puesto, clasificación completa por semanas con buscador, ganadores anteriores, tu historial y bases
socios/beneficios/index.html Bonos (/socios/beneficios/): bonos de LBANK y la tarjeta VISA (#visa). Para añadir un bono, copia un <article class="offer">
recompensas/, indicadores/, como-funciona/, tarjeta/  Páginas antiguas: redirigen a la nueva (para no romper enlaces)
assets/css/styles.css      Estilos de xztraders.com + "Área de socios" al final
assets/js/main.js          Enlaces, formulario del UID, panel del socio y animaciones
assets/js/session-redirect.js  Con la sesión abierta, la portada lleva directamente al panel
assets/js/member-guard.js  Sin sesión, las páginas de socio (panel, indicadores, premios, torneos, beneficios) llevan a la portada
assets/js/beams.js         Fondo animado del hero (three.js; si no hay WebGL se usa el fondo CSS)
assets/img/, fonts/, vendor/three/   Igual que en xztraders.com
CNAME                      Dominio de GitHub Pages (xztraders.com)
_config.yml                Qué NO publica GitHub Pages (el código de la API)
netlify/functions/api.mjs  Función de Netlify: /api/login, /api/me, /api/torneo y /api/admin/torneo
netlify/functions/torneo-job.mjs   Función de fondo: actualiza o cierra semanas con datos de LBANK
netlify/static/            Página mínima de xztraders-socios.netlify.app
src/
  handler.js               Petición → respuesta (rutas, límite por IP, caché, sesión)
  member.js                Registrado con el enlace + volumen (total, mes y mes anterior)
  history.js               Historial diario de volumen: tramos de 90 días y caché en Netlify Blobs
  tiers.js                 Niveles, ventajas y panel del socio
  blobs.js                 Netlify Blobs para las funciones
  torneo/                  Torneo semanal: config, semanas iniciales, clasificación (lib.js) y actualización (job.js)
  session.js               Token de sesión firmado (HMAC-SHA256)
  lbank.js                 Cliente firmado de la API de afiliados (el mismo que el indicador)
scripts/check-uid.mjs      Prueba la conexión con LBANK desde tu ordenador
test/                      Tests (npm test)
```

## Cuentas de socio (email y contraseña)

Con `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` y `RESEND_API_KEY` definidas, se entra con una cuenta de email verificado (`src/cuentas.js`):

- **Crear cuenta** (`POST /api/registro { email, password, uid, exchange }`): solo comprueba el formato del UID (no pregunta al exchange) y manda un email (Resend) con el enlace `https://xztraders.com/acceso/#verificar=…` (48 h). Hasta confirmarlo no se puede entrar. Un email y un UID, una sola cuenta confirmada. Que el UID sea de un socio se comprueba ya dentro: si aún no lo es (`not_registered` o `not_direct`), la cuenta entra igual al panel con todo bloqueado (`stats.pending`, `profile.pending`; `depositLocked` da true) y la primera tarea es «Regístrate en LBANK con el enlace de XZ TRADERS», con «Comprobar de nuevo» (pregunta al exchange al momento) y «Cambiar mi UID» (`POST /api/cambiar-uid { uid, exchange }` con la sesión: solo mientras está pendiente; lo comprueba al momento con los límites del login). Si sigue sin salir, el aviso lleva a Soporte. El panel lo vuelve a mirar cada 3 minutos y se desbloquea solo cuando sale como socio.
- **Confirmar** (`POST /api/verificar { token }`), **entrar** (`POST /api/login { email, password }`), **reenviar** (`POST /api/reenviar`), **contraseña olvidada** (`POST /api/olvido`, enlace `#restablecer=…` de 1 hora) y **cambiarla** (`POST /api/restablecer { token, password }`). Reenviar y olvido responden siempre igual, exista o no la cuenta; como mucho un email por minuto y cuenta.
- Contraseñas con scrypt; de los enlaces solo se guarda el SHA-256. La tabla es `socios` en Supabase (`supabase/socios.sql`), con RLS y sin políticas: solo la API, con la clave de servicio, la lee.
- Las sesiones antiguas (solo con el UID) dejan de valer y la web lleva a «Crear cuenta». La actualización del panel abierto sigue mandando el UID con la sesión de la cuenta. Sin esas variables, todo funciona como antes (UID).

## Cómo funciona

`POST /api/login` con `{ "uid": "LBA32323", "password": "…" }`:

0. Si está definida `LOGIN_PASSWORD`, la contraseña tiene que coincidir (si no, `401 bad_password`; los intentos fallidos cuentan para los límites por IP). Al refrescar los datos, el navegador manda solo el UID con la sesión abierta de ese UID (`Authorization: Bearer`), que vale en lugar de la contraseña.

1. `GET /affiliate-api/v2/invite/user/info`: el UID tiene que ser de tu equipo (`inviteResult`) y, por defecto, invitado directamente con tu enlace (`directInvitation`).
2. `GET /affiliate-api/v2/trade/user` con `tradeType=1` (futuros; ver `LBANK_TRADE_TYPES`), `startTime` y `endTime` (obligatorios; **90 días como máximo** por consulta). LBANK devuelve un registro por día (`statsDate`, `tradeAmt`, `feeAmt`) en hora de China (UTC+8). Se pide desde la fecha de registro (`createTime` de `user/info`) por tramos de 90 días y el historial se guarda en **Netlify Blobs** (store `socios-volumen`): la primera entrada de cada socio descarga hasta 3 tramos (si falta, sigue en la siguiente) y después solo se piden ayer y hoy. Con eso salen el volumen total, el del mes, el del mes anterior y el de cada día del mes. `/trade/user` nunca trae el día en curso (solo hasta ayer, según el documento de afiliados de LBANK V2.9): el volumen de hoy se suma con las operaciones de futuros de hoy (`GET /affiliate-api/v2/future/tradePageNew`, `userType=SELF`, hasta 3 páginas de 100), que salen en 1 o 2 minutos; con más operaciones vale también el resumen por horas cerradas (`/future/tradeTotalNew`) si es mayor. Si esas consultas fallan, el panel sigue con el historial (`todayFutures` en `src/member.js`). Con la página abierta, la web lo vuelve a pedir cada 5 minutos (`keepFresh` en `assets/js/main.js`; la API guarda cada resultado 4 minutos). En `/socios/cashback/`, la tarjeta «Hoy, en directo» (`renderCashbackToday`) enseña el volumen de hoy y el cashback que genera (el 10 % de la comisión real de esas operaciones); con el cashback en «próximamente» (`CB_SOON`) dice «que generarías». Solo LBANK. **Solicitud de cashback:** el socio lo solicita en Cashback (botón «Solicitar cashback», queda «Pendiente»), el dueño lo aprueba a mano en `/socios/admin/#cashback` y cada mañana le llega un Excel con las solicitudes en el informe diario (`src/solicitudes.js`, `src/xlsx.js`; ver docs/OPERACIONES.md). Sin aprobar, el panel enseña solo el volumen de hoy y «el cashback que generarías»; aprobado, sus cifras desde el día de LBANK siguiente a la aprobación. En el menú: «SOLICÍTALO», «PENDIENTE» o nada (el último estado visto, en `localStorage`). **Cálculo del cashback, siempre a la baja:** el 10 % de la comisión de futuros de cada día (de su 80 % de afiliado, el dueño da 10 puntos al socio), pero solo de la parte que paga de verdad: `feeAmt` y el `fee` de las operaciones no descuentan bonos de futuros ni cupones, así que se multiplica por `payFee / fee` de `/future/tradeTotalNew` en los días del cashback (`paidFeeRatio` en `src/member.js`, se guarda 30 min; sin dato, 1 si no tiene bono y 0,5 si lo tiene). Un día sin `feeAmt` se estima con la comisión más baja (maker, 0,02 %). La comisión real ya cambia con el activo, el tipo de orden y el nivel VIP. En la web todo sale con «≈» y redondeado hacia abajo; la calculadora usa la comisión de taker (0,06 %) y lo dice. En el menú, Cashback va destacado en verde arriba del todo (`cashbackLink`: menú lateral en escritorio y arriba de «Más» en el móvil).
3. Devuelve un token de sesión (firmado con `SESSION_SECRET`, 12 horas) y el panel: volumen (mes, total, cada día), fecha de alta, nivel de socio y lo que falta para el siguiente, objetivos del mes con su premio y ventajas.

El panel muestra el volumen exacto. Entrar solo con el UID no demuestra que la cuenta sea de quien entra: quien conozca un UID ajeno puede ver estos datos.

Al entrar, la web guarda el token en el navegador, lleva al dashboard (`/socios/`) y lo manda en `Authorization: Bearer <token>` a `GET /api/me`, que devuelve el panel sin llamar a LBANK. «Salir» borra el token. El panel guarda los datos del momento de entrar; no hay botón de actualizar: si son de antes de la publicación diaria de LBANK (hacia las 18:00 UTC) o tienen más de 3 horas, la web vuelve a llamar a `/api/login` en segundo plano (`keepFresh` en `assets/js/main.js`, cada 5 minutos con la página abierta). Si el historial aún se está descargando (primera entrada), lo vuelve a pedir al minuto; la API guarda esos resultados a medias solo 30 segundos. No se usan cookies porque la web y la API están en dominios distintos y los navegadores bloquean las cookies de terceros.

La API solo responde con CORS a los orígenes de `ALLOWED_ORIGINS` (la web). La dirección de la API está en `API_BASE`, al principio de `assets/js/main.js`, y en `connect-src` de la CSP de `index.html`: si cambia, hay que tocar los dos.

Los enlaces de las ventajas solo se envían a quien las tiene desbloqueadas.

Límites: cada entrada hace 2 llamadas a LBANK, hasta 4 la primera de cada socio (máximo 5 cada 10 s), así que cada IP puede entrar 6 veces por minuto. Los resultados se recuerdan 10 minutos si es socio y 30 segundos si no.

### Tipos de volumen (`tradeType`)

La documentación de afiliados de LBANK no es pública. Probado con un socio real (octubre de 2026):

| `tradeType` | Resultado                                                        |
| ----------- | ---------------------------------------------------------------- |
| `1`         | Su volumen de futuros (la comisión es el 0,06 % del volumen)     |
| `0`, `2`    | 0 para ese socio (opera solo futuros)                            |
| `3`         | Lo mismo que `1`                                                 |

Solo cuenta el volumen de **futuros** (`tradeType` 1). Para sumar otros tipos, ponlos en `LBANK_TRADE_TYPES` separados por comas (ej. `1,2`). Para ver el volumen de un UID:

```bash
npm run check-uid -- LBA4I71538
```

## Variables de entorno

Se configuran en Netlify, en *Site configuration → Environment variables*. Nunca van en el repositorio.

| Variable                | Obligatoria | Qué es                                                                 |
| ----------------------- | ----------- | ---------------------------------------------------------------------- |
| `LBANK_API_KEY`         | Sí          | API key de afiliado de LBANK (la misma que usa el indicador sirve)     |
| `LBANK_API_SECRET`      | Sí          | Secret key de esa API key (firma HmacSHA256)                           |
| `SESSION_SECRET`        | Sí          | 32 caracteres o más, aleatorios: `openssl rand -base64 48`. Si lo cambias, se cierran todas las sesiones |
| `ALLOWED_ORIGINS`       | No          | Otras webs que pueden usar la API, separadas por comas (xztraders.com y www.xztraders.com siempre están permitidas: `SITE_ORIGINS` en `src/handler.js`) |
| `CONTACT_URL`           | No (`https://t.me/baezza`) | Adónde lleva una ventaja desbloqueada que no tiene enlace propio |
| `URL_GRUPO_VIP`         | No          | Grupo VIP (desde el registro). Sin él, lleva al bot `@xztraders_aibot` |
| `URL_INDICADOR`         | No          | Otro enlace para el Indicador JAPONÉS (por defecto, `tradingview.com/script/stIGX5O9`; desde XZ SOCIO, con depósito) |
| `URL_BOLLINGER`         | No          | Otro enlace para las Bandas de Bollinger (por defecto, `tradingview.com/script/sotiocT3`) |
| `URL_FIBONACCI`         | No          | Otro enlace para el Fibonacci (por defecto, `tradingview.com/script/iMc5lpBV`) |
| `URL_OSCILADOR`         | No          | Otro enlace para el Oscilador (por defecto, `tradingview.com/script/1eGHEyv3`) |
| `URL_SENALES`           | No          | Otro enlace para las Señales (por defecto, `tradingview.com/script/v5SOXPAv`)  |
| `URL_MENTORIA`          | No          | Reserva de la mentoría 1 a 1                                           |
| `URL_GRUPO_PRIVADO`     | No          | Otro enlace para el Grupo Privado (XZ ÉLITE; por defecto, la invitación de Telegram) |
| `URL_LINEA_DIRECTA`     | No          | WhatsApp de Baezza (XZ MAESTRO): pon el enlace `https://wa.me/<número>` |
| `URL_VOLUME_PROFILE`    | No          | Otro enlace para el Volume Profile (por defecto, `tradingview.com/script/I8eiwOqZ`) |
| `URL_MAPA_LIQUIDACIONES` | No        | Otro enlace para el mapa de liquidaciones (por defecto, `tradingview.com/script/8Cth9WV5`) |
| `URL_VIAJE`             | No          | Reserva del viaje con Baezza (XZ LEYENDA)                              |
| `BINGX_API_KEY`         | Para BingX  | Clave de la API de agentes de BingX (acceso de socios de BingX). Márcala como secreta. Sin ella, el acceso con BingX sale como «muy pronto» |
| `BINGX_API_SECRET`      | Para BingX  | Clave secreta de la misma API. Márcala como secreta |
| `LOGIN_PASSWORD`        | No          | Contraseña de socios (la misma para todos). Sin ella (ahora), basta el UID; si se activa, hay que volver a poner el campo de contraseña en la portada. Márcala como secreta; si la cambias, las sesiones abiertas siguen valiendo hasta que caduquen (12 h) |
| `SUPABASE_URL`          | Para las cuentas | URL del proyecto de Supabase (Settings → API), p. ej. `https://abcd.supabase.co` |
| `SUPABASE_SERVICE_KEY`  | Para las cuentas | Clave `service_role` (secret) de Supabase. Márcala como secreta; nunca en la web |
| `RESEND_API_KEY`        | Para las cuentas | Clave de la API de Resend. Márcala como secreta |
| `MAIL_FROM`             | No          | Remitente de los emails (`XZ TRADERS <no-reply@xztraders.com>`); el dominio tiene que estar verificado en Resend |
| `SITE_URL`              | No          | Web de los enlaces de los emails (`https://xztraders.com`) |
| `REPORT_TO`             | Para el informe | Email al que llega el informe diario (`src/informe.js`). Sin él, no se manda |
| `CORREOS_OFF`           | No          | `1` apaga los emails automáticos según la fase (`src/correos.js`) sin tocar código |
| `TORNEO_ADMIN_KEY`      | Para `/socios/admin/` | Clave de la página de administración del torneo (12 caracteres o más, larga y aleatoria) |
| `REQUIRE_DIRECT_INVITE` | No (`true`) | `false` acepta también a los invitados por tus subafiliados            |
| `SESSION_HOURS`         | No (`12`)   | Horas que dura la sesión                                               |
| `LBANK_TRADE_TYPES`     | No (`1`)    | Tipos de `tradeType` que se suman para el volumen (1 = futuros)        |

Los enlaces tienen que empezar por `https://`. Los enlaces públicos (LBANK y tu Telegram) y los mensajes de error están al principio de `assets/js/main.js` (`LINKS` y `LOGIN_MESSAGES`).

«Operar en LBANK» en el móvil (`LBANK_APP` e `initTradeLinks` en `assets/js/main.js`): en Android e iPhone intenta abrir la app de LBANK en futuros (`lbank://lbk.app/future/futuresPage`, la ruta que usa la propia web de LBANK). En Android, si no está instalada, el navegador va a `LINKS.trade`; en iPhone, si la página sigue a la vista 2,5 s después, también. En el ordenador abre la web en otra pestaña, como antes.

## Probar en local

```bash
cp .env.example .env              # rellena tus claves (.env no se sube al repo)
npm run check-uid -- LBA32323     # llama a LBANK de verdad y muestra la respuesta
npm run dev                       # web + API en http://localhost:8888 (Netlify CLI)
npm test                          # tests con LBANK simulado
```

## Publicar

### API en Netlify

Proyecto `xztraders-socios` (`https://xztraders-socios.netlify.app`), con las variables de entorno de arriba ya configuradas. Para que se despliegue solo con cada push: en Netlify, *Project configuration → Build & deploy → Link repository* y elige este repositorio y la rama `main`.

### Web en GitHub Pages

Igual que xztraders.com:

1. En GitHub, *Settings → Pages → Build and deployment → Source*: **Deploy from a branch**, rama `main`, carpeta `/ (root)`.
2. Cada push a `main` publica la web en un minuto. `_config.yml` deja fuera el código de la API (`src/`, `netlify/`, `test/`…).
3. En *Settings → Pages → Custom domain*, `xztraders.com` con *Enforce HTTPS*.
4. En Openprovider, en la zona DNS de `xztraders.com`, crea un registro **CNAME** `socios` → `baezza-git.github.io`.

## Seguridad

- Entrar solo con el UID no demuestra que la cuenta sea tuya: quien conozca un UID ajeno ve su nivel, su volumen y sus ventajas. Para las ventajas personales (mentoría), lo recomendable es que el enlace lleve a un sitio donde Baezza confirme a la persona (por ejemplo, su Telegram).
- La web no carga nada de fuera: fuentes y three.js están en el propio repo.
- `index.html` lleva una política de seguridad (`Content-Security-Policy`). El `<script>` y el `<style>` del `<head>` están autorizados por su huella SHA-256: **si cambias cualquiera de los dos, actualiza su huella**:

```bash
printf '%s' 'CONTENIDO_EXACTO_ENTRE_LAS_ETIQUETAS' | openssl dgst -sha256 -binary | base64
```

- La API solo acepta peticiones del navegador desde las webs de `ALLOWED_ORIGINS` (cabecera `Origin`). El token caduca a las 12 horas, va firmado con HMAC-SHA256 y no se puede falsificar sin `SESSION_SECRET`; si mide más de 4 KB ni se lee.
- **Límites contra el abuso** (`src/limits.js`), guardados en Netlify Blobs (`socios-limites`, consistencia fuerte) para que valgan en todas las instancias de la función; si Blobs falla, se cuenta en memoria:
  - por IP: 10 intentos de entrar cada 10 minutos (también con UID no válidos) → `rate_limited`;
  - por red (/24 en IPv4, /64 en IPv6): 25 intentos cada 10 minutos, para quien va cambiando de IP dentro de un bloque (proxys, IPv6) → `rate_limited`;
  - por IP: 5 UID distintos al día → `too_many_uids` (frena a quien prueba UID ajenos);
  - por UID: 20 intentos por hora, vengan de la IP que vengan → `rate_limited`;
  - global: 10 comprobaciones en LBANK por minuto, para no agotar la cuota de la clave (5 peticiones cada 10 s) → `busy`. Las actualizaciones en segundo plano de los paneles abiertos (con la sesión del mismo UID, sin contraseña) solo pueden usar 6: las otras 4 quedan para quien entra (`REFRESH_RESERVE`).
  Las IP y los UID se guardan como HMAC con `SESSION_SECRET`, nunca en claro. Además, Netlify corta a 30 peticiones por minuto por IP antes de ejecutar la función (`rateLimit` en `netlify/functions/api.mjs`).
- El resultado de cada UID se guarda 4 minutos en Blobs: volver a entrar no gasta llamadas a LBANK.
- Los errores nunca devuelven detalles (solo un código); el detalle queda en el registro de Netlify, sin claves. Las respuestas de la API llevan `Cache-Control: no-store`, `nosniff`, `X-Frame-Options: DENY` y CSP.
- La web (GitHub Pages) no puede enviar cabeceras: la CSP va en `<meta>` y, si alguien la mete en un iframe, la página se oculta (script del `<head>`). `netlify/static/_headers` protege la página de la API en Netlify.
- Las claves de LBANK y `SESSION_SECRET` solo están en las variables de entorno de Netlify; márcalas como secretas. Si `SESSION_SECRET` cambia, se cierran todas las sesiones.

## Torneo semanal

El torneo es privado: solo lo ven los socios con sesión. `/socios/torneos/` tiene toda la clasificación (premios y cuenta atrás, tu puesto, podio, buscador de UID, Top 20 y todos los participantes, ganadores anteriores, tu historial y bases). Es lo único de premios que se ve en la web de socios: `/socios/premios/` redirige a Inicio, que no enseña premios. Los pagos están en `/socios/admin/`.

Todo el torneo vive en Netlify (antes era el repositorio `torneos-lbank` con lbank.xztraders.com):

- **Datos**: Netlify Blobs, store `socios-torneo` (`src/torneo/job.js`, `KEYS`): cada semana con los UID ocultos, la lista con los UID completos (solo para pagar) y el estado de la última ejecución. La primera vez se copian las semanas que ya estaban publicadas (`src/torneo/seed.js`). La configuración (premios, inicio, cierre…) está en `src/torneo/config.js`. Premios de cada semana (`weekRules` en `src/torneo/lib.js`): los de `premios_especiales` si la semana los tiene (2026-S46: 160/110/80/30/20); antes de `premios_desde` (2026-S47), `premios_anteriores` (100/70/50/20/10) sin mínimo; desde ahí, `premios` (180/100/60/40/20) con `volumen_minimo_premio` (100.000 USDT): quien no llega no cobra aunque quede entre los 5 primeros y ese premio queda desierto.
- **Actualización**: ya no corre sola (diciembre de 2026: no hay torneo; se quitó `netlify/functions/torneo-cron.mjs`). Con eso también deja de actualizarse el ranking del mes. Antes, cada hora (minuto 7, UTC) lanzaba `netlify/functions/torneo-job.mjs`; se puede lanzar a mano desde `/socios/admin/`. Lo que hacía: la actualización diaria de la semana en curso tras las 19:00 UTC (cuando LBANK ya ha publicado el día; si aún no lo tiene, reintenta 2 veces) y, el lunes desde las 09:00 de Madrid, el cierre de la semana anterior (si LBANK aún no tiene el domingo, reintenta cada hora, como mucho 6 h). Pide a LBANK el equipo (`/invite/user/team/list`) y el volumen de futuros de cada invitado directo (`/trade/user`), con una pausa de 2,5 s entre consultas. No publica si el equipo llega vacío o el volumen total baja más de un 10 % (`volumeDropError`). La función de fondo solo acepta la clave que deriva de `SESSION_SECRET` (`jobKey`).
- **Socios**: `GET /api/torneo` (con el token de sesión) devuelve la configuración y todas las semanas.
- **Pagos** (`/socios/admin/`, por secciones: «Pendiente de pagar», «Pagos por volumen», «Pagos del torneo» y «Pagos por racha de 7 días»; `weeklyPayouts` en `src/torneo/job.js` junta los de cada lunes): por cada semana cerrada desde la 2026-S47, los premiados del torneo, los ganadores del reto semanal «7 días» y, si esa semana terminó un mes, los ganadores del premio por operar de ese mes. La actualización diaria calcula ese premio para todos los socios cuando LBANK publica el último día del mes (`v1/mes/<AAAA-MM>`, desde 2026-11). Cada pago se marca como hecho desde `/socios/admin/` (`POST /api/admin/torneo` con `{ action: 'paid', clave, pagado }`, guardado en `v1/pagados`).
- **Administración**: `/socios/admin/` (no está en el menú, `noindex`) con la clave de `TORNEO_ADMIN_KEY`: estado y registro de la última ejecución, botones para actualizar o cerrar ya (con «Forzar»), ganadores de cada semana con el UID completo para pagar (y, desplegando, toda la clasificación con UID completos; las semanas que venían de la web antigua los recuperan de LBANK en la siguiente actualización, sin cambiar lo publicado) y las imágenes para redes (historia 1080 × 1920 y post 1080 × 1350, dibujadas en el navegador con las fuentes y el logo de `assets/torneo/`). API: `GET`/`POST /api/admin/torneo` con la cabecera `X-Admin-Key`; 5 claves mal en 15 minutos bloquean la IP un rato.

Los UID van ocultos (`LBA***1538`) pero son únicos, así que la web busca la entrada que encaja con el UID completo del socio (`loadTournament` en `assets/js/main.js`).

## Navegación instantánea en el área de socios

- **Precarga** (Chrome y Edge): `initPrerender` en `main.js` añade unas reglas `speculationrules` (`PRERENDER_RULES`) que descargan ya las páginas de `/socios/` y preparan del todo la que vas a abrir al pasar el ratón o tocar el enlace. La CSP de cada página de socio lleva la huella sha256 de `PRERENDER_RULES`: si cambias las reglas, cambia también la huella (lo comprueba `test/api.test.js`).
- **Transición entre paneles** (`@view-transition` en `styles.css`, Chrome, Edge y Safari 18.2+): la página sale hacia arriba y la nueva entra desde abajo; el menú lateral y las barras se quedan quietos y la opción activa (`.xz-pill`, la añade `sideLink` y la barra de abajo) se desliza de un botón al otro. `main.min.js` lleva `blocking="render"` en las páginas de socio: el navegador no pinta hasta que los menús están puestos, así no aparecen de golpe ni parpadean en la transición.
- **Copias en el navegador** (`dataCache`, sessionStorage, se borran al salir): el panel de `/api/me` va con su token (`saveSession`, `cachedProfile`), así que Inicio y el resto de páginas lo pintan al momento; noticias, ciclo, miedo y codicia, ballenas y academia se guardan unos minutos (`apiJson`).

## Animaciones y carga

- **Área de socios:** `initEnter` (main.js) añade `.xz-enter` al mostrarse la página (si se preparó por detrás, al abrirla). Con eso las secciones suben con un fundido una detrás de otra, las barras de progreso se llenan y las cifras del panel cuentan desde 0 (`countUp`, solo la primera vez). Las tarjetas se elevan al pasar el ratón y los botones se hunden al pulsar. Las secciones que están más abajo entran al hacer scroll (`initScrollIn`, `.xz-reveal`), los textos «Cargando…» brillan mientras llegan los datos (`initLoadingShine`), en el alta en 3 pasos la línea se rellena y el paso de ahora late, y los botones tienen un brillo al pasar el ratón. Con «reducir movimiento» no hay animaciones.
- **Portada:** `assets/js/beams.js` solo carga `beams-scene.js` (el fondo 3D con three.js, ~180 KB) cuando la página ya está pintada y el navegador está libre; con «ahorro de datos» no se carga y se queda el fondo CSS.

## JavaScript y estilos comprimidos

Las páginas cargan `assets/js/main.min.js` y `assets/css/styles.min.css`, sin comentarios ni espacios (un 30 % menos que descargar y que leer en el móvil). Se edita siempre el original (`main.js`, `styles.css`) y después:

```
npm run build
```

`scripts/build.mjs` usa esbuild (versión fija) y pone en la primera línea de cada `.min` la huella del original; `test/build.test.js` falla si están desfasados o si alguna página carga el original. Al cambiarlos, sube también el `?v=` de las páginas.

## Operación diaria, registros e informe

Todo lo que pasa solo cada día (horas, qué hace, dónde mirar si falla y qué hacer) está en **[docs/OPERACIONES.md](docs/OPERACIONES.md)**.

## Emails automáticos según la fase del socio

`src/correos.js`. Cada día a las 16:07 y 17:07 UTC (`netlify/functions/correos-cron.mjs` → función de fondo `correos-job.mjs`) se revisa con el exchange cada cuenta confirmada (no la master ni las dadas de baja) y se decide su fase:

| Fase | Cuándo | Emails (días desde que entra en la fase) |
| --- | --- | --- |
| `uid` | su UID aún no sale como socio de XZ TRADERS | 1, 3 y 7 |
| `deposito` | es socio, sin el depósito mínimo | 1, 4 y 10 |
| `operar` | ha depositado, sin su primera operación de futuros | 1, 3 y 8 |
| `activo` | ha operado en los últimos 30 días | solo «ya tienes todo desbloqueado» al llegar desde las anteriores |
| `inactivo` | 30 días o más sin operar | al cumplir 30, 37 y 60 días |

- Nunca más de un email cada 2 días. Al cambiar de fase empieza la serie de la nueva.
- Cada cuenta se revisa una vez al día, una cada 6 s (límite de LBANK); si no da tiempo, las que faltan van primero en la pasada siguiente.
- Baja: enlace a `/baja/` en cada email y cabecera `List-Unsubscribe` (un clic en Gmail) → `POST /api/baja` con la firma de `unsubToken`. Columnas `mail_*` de `supabase/socios.sql`.
- Para apagarlo sin tocar código: variable `CORREOS_OFF=1` en Netlify.

## App web (instalar en el móvil)

- **Ficha de la app:** `manifest.webmanifest` (nombre, colores, se abre en `/socios/`, atajos a Scalping 1min, Intradía 1H y Noticias) e iconos `assets/img/app-192.png`, `app-512.png`, `app-maskable-512.png` (Android, recortable) y `apple-touch-icon.png` (iPhone). Cada página la enlaza con `<link rel="manifest">` y las etiquetas `apple-mobile-web-app-*`; la CSP ya permite `manifest-src 'self'`.
- **Instalar:** `initInstall` (main.js). En Android, Chrome manda `beforeinstallprompt` y el botón «Instalar» abre su ventana. En iPhone y iPad no hay botón posible: se abre una guía (Compartir → «Añadir a pantalla de inicio»). Sale un aviso en el Inicio (móvil y tableta; «Ahora no» lo oculta 30 días) y la casilla «Instalar app» en el menú «Más». Abierta ya como app (`display-mode: standalone`), no sale nada.
- En iPhone, la app instalada no comparte la sesión con Safari: la primera vez hay que entrar con email y contraseña.
- Sin service worker (no hace falta para instalarla y así no hay copias viejas de la web).

## Siguiente paso en el menú

`nextStep()` (main.js) lee la fase del socio del token de la sesión, con el mismo criterio que los emails (`stageOf`, src/correos.js), y `stepCard()` la destaca arriba del menú lateral (escritorio) y del menú «Más» (móvil, con un punto en el botón «Más»):

| Fase | Texto | Lleva a |
| --- | --- | --- |
| UID sin verificar | Paso 1 de 3 · Verifica tu UID (o «Hazte socio con nuestro enlace» si la cuenta es de otro enlace) | Inicio, tareas |
| Sin depósito | Paso 2 de 3 · Deposita 100 USDT o USDC | Inicio, tareas |
| Sin operar nunca | Paso 3 de 3 · Haz tu primera operación | Operar en LBANK/BingX |
| 30+ días sin operar | N días sin operar · Vuelve a operar hoy | Operar en LBANK/BingX |

Activos, master y cuentas demo no ven nada. Con el historial a medias (`complete: false`) tampoco se dice «primera operación».

También en la página: `initStepBanner()` lo pone debajo de la cabecera (no en las páginas bloqueadas, que ya enseñan el aviso de depósito, ni en el Inicio salvo para volver a operar). Con el aviso en la página, el de instalar la app no sale: un aviso a la vez.

## Textos

Web sencilla: frases cortas, con marketing, que inviten a operar como trader de XZ TRADERS sin presionar. Sin resultados ni testimonios inventados; se mantienen «No es un pago» y «no es una recomendación de inversión».

## Alta de socio en 3 pasos

`onboardCard()` (main.js) sustituye al antiguo aviso de bloqueo y a la lista de tareas mientras falte alguno de estos pasos: **Tu cuenta** (con nuestro enlace) → **Depósito** (100 USDT o USDC) → **1.ª operación**. Arriba, los 3 pasos y en cuál está; debajo, el paso de ahora: título, por qué, qué hacer (2 o 3 pasos cortos), uno o dos botones y «¿Dudas? Habla con Soporte» (Telegram). En las páginas bloqueadas, además, «Desbloquea X en N pasos». Con los 3 pasos hechos, el Inicio vuelve a la lista de niveles (XZ BRONCE, XZ PLATA).

**«¿No te detectamos? Encuentra el fallo»** (`uidDoctor`, paso 1): preguntas de sí o no para saber por qué el UID aún no sale como socio. Se abre solo si «Ya me he registrado» no lo encuentra.

1. ¿Creaste la cuenta con nuestro botón «Crear cuenta»? No → crear una nueva con nuestro enlace y poner su UID.
2. ¿Tu UID es exactamente este? (se enseña el de la sesión) No → corregirlo ahí mismo (`uidForm`, `/api/cambiar-uid`).
3. ¿Te registraste hace menos de 10 minutos? Sí → esperar y volver a comprobar. No → escribir a Soporte.

Si la cuenta es de otro enlace (`not_direct`), una sola pregunta: ¿tienes otra cuenta con nuestro enlace? Sí → poner su UID; No → crear una nueva.
