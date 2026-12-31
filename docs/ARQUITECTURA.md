# Arquitectura

Cómo está hecho xztraders.com: las piezas, cada archivo y cómo se hablan.

## 1. Piezas

```
Navegador ──► xztraders.com (GitHub Pages, rama main) ── HTML + main.min.js + styles.min.css
    │
    └── fetch / sendBeacon ──► xztraders-socios.netlify.app/api/* (Netlify Functions)
                                  │
                                  ├─► LBANK (API de afiliados)  ─ ¿es socio?, depósito, volumen, comisión
                                  ├─► BingX (API de agentes)     ─ lo mismo para socios de BingX
                                  ├─► Supabase (REST)            ─ cuentas, contadores, registros
                                  ├─► Resend                     ─ emails
                                  ├─► Netlify Blobs              ─ cachés, límites, fotos, vigilancia
                                  └─► OKX, Bitstamp, Watcher Guru ─ datos de mercado
```

- La web y la API están en **dominios distintos**: la API responde con CORS a `xztraders.com` y a `ALLOWED_ORIGINS`. La sesión es un token firmado que la web guarda en `localStorage` (`xz_socio`) y manda en `Authorization: Bearer`. No usa cookies.
- **GitHub Pages** publica la raíz de `main`, salvo lo que excluye `_config.yml` (`src`, `netlify`, `scripts`, `test`…).
- **Netlify** publica `netlify/static` (una página mínima) y las funciones de `netlify/functions`. `netlify.toml` lleva las cabeceras de seguridad y el comando de build (`npm test`).

## 2. Web (GitHub Pages)

### Páginas

Cada página tiene `<body data-page="…">`, y `main.js` arranca lo suyo según ese valor (`PAGE`, al final del archivo).

| Ruta | `data-page` | Qué es |
| --- | --- | --- |
| `/` (`index.html`) | `inicio` | Portada pública de venta: qué tienes, cashback 10 %, exchanges, FAQ (7) y calculadora de cashback |
| `/empezar/` | `empezar` | Registro guiado en 3 pasos: elegir exchange → abrir cuenta con el enlace → UID + email + contraseña. `?ex=lbank\|bingx` preselecciona |
| `/acceso/` | `acceso` | Entrar, registrarse, verificar el email (`#verificar=`), cambiar la contraseña (`#restablecer=`) |
| `/baja/` | `baja` | Darse de baja de los emails automáticos |
| `/privacidad/` | `privacidad` | Política de privacidad, sin datos del titular |
| `/socios/` | `panel` | **Inicio** del área de socios. Arriba, la tarjeta de cashback (`[data-hcb]`); luego tareas, nivel y herramientas |
| `/socios/cashback/` | `cashback` | Cashback 10 % (solo LBANK): solicitar, estado, hoy en directo y días |
| `/socios/exchanges/` | `exchanges` | LBANK y BingX, con el marketing (imágenes `assets/img/ex-*.svg`) |
| `/socios/indicadores/` | `indicadores` | Los 8 indicadores de TradingView |
| `/socios/beneficios/` | `beneficios` | Bonos de LBANK: la lista `BONOS` de `main.js` (enlace, texto y fin de cada uno). Salen con los días que quedan y se quitan solos al terminar; «HOT» en el menú mientras haya alguno |
| `/socios/notificaciones/` | `notificaciones` | Grupo Privado en el menú (grupo VIP y señales, bot de Telegram) |
| `/socios/academia/` | `academia` | Vídeos (la lista viene de `/api/academia`) |
| `/socios/estrategia/` | `estrategia` | Scalping Japonés |
| `/socios/tradingview/`, `/socios/intradia/` | `tradingview`, `intradia` | Scalping 1 min e Intradía 1 H (indicadores calculados en la API). Herramientas de dibujo (`drawInit`, `DrawPrimitive` en main.js), guardadas en el navegador (`xz_dibujos:página:moneda:temporalidad`) |
| `/socios/volumen/`, `/socios/fibonacci/`, `/socios/ema/` | … | Herramientas de gráfico |
| `/socios/liquidaciones/`, `/socios/ballenas/`, `/socios/ciclo/`, `/socios/noticias/`, `/socios/calendario/` | … | Mercado |
| `/socios/perfil/` | `perfil` | Alias, foto y contraseña (el alias sale en el Ranking y no se repite: `alias_taken`). A quien no tiene alias, en las demás páginas sale el popup «Elige tu alias» una vez cada 24 h (`showAliasPopup`, `localStorage xz_alias_pop:<cuenta>`) |
| `/socios/ranking/` | `ranking` | Ranking semanal de volumen de futuros en LBANK (`/api/ranking`). Para todos los socios, sin depósito. Rango de trader debajo de cada alias; fotos de perfil con `/api/ranking/foto?f=<clave>` (la clave la da `/api/ranking`, no dice quién es) |
| `/socios/admin/` | `admin` | Administración (solo la cuenta master). Usa `assets/js/admin.js` |
| `socios/{logros,miedo,premios,reto-10k,torneos,ventajas}/` | — | **Solo redirecciones** de funciones quitadas |

### JavaScript y CSS

| Archivo | Qué hace |
| --- | --- |
| `assets/js/main.js` → `main.min.js` | Toda la web (unas 7.300 líneas). Arriba: `LINKS` (enlaces de referido), `API` (rutas) y el reporte de errores de la web. `SIDE_GROUPS` y `PAGE_META` definen el menú. Al final, el arranque por `PAGE` |
| `assets/js/admin.js` | La administración (sin minificar) |
| `assets/js/session-redirect.js` | Con la sesión abierta, la portada lleva al panel |
| `assets/js/member-guard.js` | Sin sesión, las páginas de socio llevan a `/acceso/` |
| `assets/js/beams.js`, `beams-scene.js` | Fondo 3D de la portada (three.js en `assets/vendor/`) |
| `assets/css/styles.css` → `styles.min.css` | Todos los estilos. El área de socios va al final. Clases por bloque: `.lp-*` portada, `.dash-*` panel, `.hcb*` cashback de Inicio, `.cb-*` cashback, `.su-*` registro… |
| `scripts/build.mjs` | `npm run build`: minifica JS y CSS |

Funciones de `main.js` que conviene conocer:
- `renderDashboard(profile)`: pinta Inicio. Se llama al cargar y cada 5 min (`keepFresh`).
- `renderHomeCashback` / `loadHomeCashback`: tarjeta de cashback de Inicio.
- Ayudas del cashback: `cbCachedState`/`cbSaveState` (localStorage `xz_cb_estado`), `cbSince`, `cbActive`, `formatCb`, `floorCb`, `cbWhen`, `cashbackApi`.
- `initSignup`: registro guiado. `state.ex` empieza vacío. `[data-su-ex-need]` se oculta hasta elegir exchange. `SIGNUP_UID` valida el formato del UID.
- `applyDepositGate(PAGE)`: bloquea las herramientas sin depósito (`GATED`).
- `initVisit`: visitas (`POST /api/visita`). El reporte de errores manda `POST /api/error` (arriba del archivo).

## 3. API (Netlify)

### Funciones

| Archivo | Cuándo | Qué hace |
| --- | --- | --- |
| `netlify/functions/api.mjs` | Cada petición a `/api/*` | Llama a `handleApi` (`src/handler.js`) con los almacenes de Blobs y `saveLogs: true`. Límite de 120 peticiones por minuto por IP en el CDN |
| `ranking-cron.mjs` → `ranking-job.mjs` | Cada hora, en el minuto :41 | Ranking semanal (`src/ranking.js`): `tradeTotalNew` SELF de cada socio de LBANK desde el lunes 00:00 de China y, para el rango de trader (volumen acumulado de siempre), `trade/user` día a día (historial propio en `v1/rk/<uid>`; la primera vez, la fecha de alta con `invite/user/info`). Despacio (1 consulta cada 2,5 s). Lo guarda en Blobs (`socios-volumen`, `v1/ranking`). En segundo plano (hasta 15 min) |
| `correos-cron.mjs` → `correos-job.mjs` | 16:07 y 17:07 UTC | Revisión de socios y emails automáticos (`src/correos.js`). La tarea larga va en segundo plano (hasta 15 min) |
| `informe-cron.mjs` → `informe-job.mjs` | 07:37 UTC | Informe diario (`src/informe.js`) |
| `vigilancia-cron.mjs` | Cada hora, en el minuto :23 | Vigilancia (`src/vigilancia.js`). A las 04 UTC borra los registros de más de 30 días |
| `frescura-cron.mjs` → `frescura-job.mjs` | Cada 2 min, hasta el 28-12-2026 | Medición temporal (`src/frescura.js`) |

Las tareas en segundo plano solo se ejecutan con una clave HMAC derivada de `SESSION_SECRET` (`mailJobKey`, `reportJobKey`, `frescuraKey`).

### Rutas (`src/handler.js`, función `route`)

| Ruta | Método | Para qué |
| --- | --- | --- |
| `/api/login` | POST | Entrar `{email,password}`; `{uid}` solo actualiza el panel abierto |
| `/api/registro`, `/api/verificar`, `/api/reenviar`, `/api/olvido`, `/api/restablecer`, `/api/cambiar-uid` | POST | Cuentas (`src/cuentas.js`) |
| `/api/me` | GET | Panel del socio (`buildProfile`, `src/tiers.js`) |
| `/api/cashback` | GET, POST | Estado y solicitud del cashback (`src/solicitudes.js`). BingX → `lbank_only` |
| `/api/perfil` | GET, POST | Alias, Telegram (opcional y oculto), foto y contraseña (`src/perfil.js`) |
| `/api/logros`, `/api/academia` | GET | Logros (sin uso en el menú) y vídeos |
| `/api/mercado/{mapa,scalping,intradia,noticias,ciclo,ballenas}` | GET | Datos de mercado (con caché) |
| `/api/mercado/calendario` | GET | Lista rápida del calendario (respaldo de Investing): EE. UU., importancia alta, de Forex Factory, traducida, 30 min de caché |
| `/api/ranking` | GET | Ranking semanal (`src/ranking.js`): `{semana, fin, actualizado, total, top:[{puesto, nombre, volumen, yo?}], yo:{puesto, volumen, faltan}, atrasado?}`. Con sesión de socio. `nombre` = alias o UID con asteriscos (lo hace el servidor; nunca sale el UID entero ni el id de la cuenta). Lee lo que guarda ranking-job, como mucho una vez por minuto |
| `/api/directo` | GET | ¿Está el dueño en directo en YouTube? (`src/directo.js`). Lee la pestaña «Directos» del canal (sin claves): `{ok, live, url}`. Sin sesión; YouTube se mira cada 2 min (al minuto si falla). Para el botón de arriba del área de socios (`buildLive` en main.js), que sustituye al buscador: «YouTube» lleva al canal (`https://www.youtube.com/@baezza/`) y, en directo, «EN DIRECTO» en rojo lleva a ese directo |
| `/api/mercado/velas?moneda=ETH&tf=15m&paginas=3` | GET | Velas de OKX para Volume Profile, Fibonacci y EMA 200 (`src/velas.js`). Con sesión y depósito; unos segundos en caché. Si falla (503), la web las pide directamente a OKX |
| `/api/visita` | POST | Visitas y pasos del registro (contadores) |
| `/api/error` | POST | Errores de JavaScript de la web → `web_error` |
| `/api/salud` | GET | Salud: `{ok, servicios:{api,config,base_datos,correo}, ts}`; 503 si algo falla |
| `/api/baja` | POST | Baja o alta de los emails automáticos (enlace firmado) |
| `/api/admin/login` | POST | Sesión de administración (solo la cuenta `master`) |
| `/api/admin/cashback` | GET, POST | Lista y aprobación de solicitudes |
| `/api/admin/uid` | GET | Consultar un UID de LBANK (`src/consulta.js`). Con `&devuelto=AAAA-MM-DD,…` (hasta 5 días): lo que LBANK le ingresó al socio cada día de tu comisión (`commission` de `/commission/details/trade_with_deduction` de ese día), para la columna «Le devolvió LBANK» |
| `/api/admin/estadisticas` | GET | Estadísticas en directo (`liveStats`) |
| `/api/admin/panel` | GET | Resumen y Socios por día, semana o mes (`src/panel.js`): totales, lo del periodo, embudo y cada socio con fase, depósito y volumen (LBANK: historial del ranking, `v1/rk/<uid>`; BingX: `v1/bingx/bx:<uid>`, al día cada hora con `syncBingxVolumes` en `ranking-job`). 30 s en memoria |
| `/api/admin/correos-prueba` | POST | Manda a `REPORT_TO` un ejemplo de cada correo de rescate (`sampleEmails` en `src/correos.js`): los 12 nuevos o los 24, LBANK o BingX, asunto «[Prueba] …», en una sola llamada a Resend (`/emails/batch`). Uno cada 2 min |
| `/api/admin/exchange` | GET | Registros y equipo en LBANK y BingX (`src/afiliados.js`) |
| `/api/admin/kickback` | GET | «Comprobar el 10 %» (`src/kickback.js`) |
| `/api/admin/revenue` | GET | Revenue: volumen de los directos y comisión que te pagan (`src/revenue.js`) |

Todas las respuestas llevan `nosniff`, `X-Frame-Options: DENY`, `no-store` y HSTS. Los errores nunca devuelven detalles.

### Módulos de `src/`

| Módulo | Qué hace |
| --- | --- |
| `handler.js` | Rutas, CORS, sesión, límites, cachés, salud y errores de la web |
| `session.js` | Token HMAC-SHA256 (`createSession`, `readSession`, `readBearer`) |
| `cuentas.js` | Cuentas en Supabase (`supabaseAccounts`, `memoryAccounts` para pruebas), contraseñas scrypt, emails de verificación y contraseña (`resendMailer`) |
| `member.js`, `lbank.js`, `history.js` | ¿Es socio de LBANK?, depósito, volumen (historial en Blobs), firma de LBANK |
| `bingx.js` | Lo mismo para BingX |
| `tiers.js` | Niveles (`TIERS`), ventajas (`BENEFITS`), depósito mínimo (100 USDT/USDC) y el panel (`buildProfile`) |
| `cashback.js` | Cálculo del 10 % de la comisión por día de LBANK y cuándo se paga |
| `solicitudes.js` | Estados de la solicitud de cashback (`cashbackState`, `adminRow`) |
| `correos.js` | Fases del socio y emails automáticos |
| `informe.js` | Informe diario y estadísticas en directo; `xlsx.js` hace el Excel |
| `dinero.js` | Para el informe: depósitos y saldo de cada socio (LBANK y BingX, `v1/informe/saldos`) y su resultado estimado (pérdidas, ganancias, posibles liquidaciones y retiradas: `estimateResults`), y las liquidaciones por día y del mes (`monthLiquidations`, `v1/informe/liquidaciones`) |
| `mercado-dia.js` | Para el informe: precio de BTC, ETH y SOL del día en OKX |
| `estadisticas.js` | Contadores diarios (`track`, `supabaseStats`, `memoryStats`, `madridDay`) |
| `log.js` | Registros: `log()`, `limpiar()`, `flushLogs()`, `loggedMailer()` |
| `vigilancia.js` | Comprobaciones de cada hora y avisos (`checkAll`, `diffAlerts`, `runWatch`, `purgeLogs`) |
| `limits.js` | Límites contra el abuso (en Blobs, con respaldo en memoria) |
| `perfil.js` | Alias, foto (256×256) y contraseña |
| `afiliados.js`, `kickback.js`, `revenue.js`, `consulta.js` | Administración: datos de afiliado, comprobar el 10 %, revenue y consultar UID |
| `scalping.js`, `intradia.js`, `heatmap.js`, `ciclo.js`, `ballenas.js`, `noticias.js`, `calendario.js`, `monedas.js` | Mercado e indicadores |
| `academia.js`, `logros.js`, `demo.js` | Vídeos, logros y la cuenta demo (`PACOMASTER`) |
| `blobs.js` | Netlify Blobs con manejo de fallos |
| `frescura.js` | Medición temporal (borrar después del 28-12-2026) |

## 4. Datos

### Supabase (`supabase/socios.sql`)

| Tabla | Contenido |
| --- | --- |
| `socios` | Una fila por cuenta: `email`, `pass_hash` (scrypt), `exchange` (`lbank`/`bingx`), `uid`, `verified`, `master`. Además: `mail_*` (fase y emails automáticos), `cb_*` (cashback: `cb_estado` pendiente/aprobado/rechazado, `cb_desde`, `cb_datos`), `alias` y `foto_at` |
| `estadisticas` | Contadores por día de Madrid (`dia`, `clave`, `valor`). Se suman con la función `sumar_estadisticas`. Claves en `docs/OPERACIONES.md` |
| `registros` | Errores, avisos, emails y vigilancia (`ts`, `nivel`, `evento`, `datos`), 30 días |
| `frescura` | Temporal (`supabase/frescura.sql`). Borrar después del 28-12-2026 |

Todas las tablas tienen RLS y solo `service_role` puede usarlas: la web nunca habla con Supabase.

### Netlify Blobs

| Almacén | Contenido |
| --- | --- |
| `socios-volumen` | Historial de volumen por UID (caché). También `v1/hoy/<uid>`: lo último que se vio de hoy en LBANK, para que ayer no desaparezca del panel en los ~45 min que tarda `/trade/user` tras la medianoche de China (`bridgeYesterday`, src/member.js) |
| `socios-limites` | Límites contra el abuso y resultados recientes por UID |
| `socios-fotos` | Fotos de perfil (`v1/<id>`) |
| `socios-logros` | Logros |
| `socios-vigilancia` | Último estado de la vigilancia (qué se avisó y cuándo) |

### En el navegador (`localStorage`)

`xz_socio` (token de sesión) y `xz_cb_estado` (último estado del cashback). Sin cookies.

## 5. Variables de entorno (Netlify)

La lista completa está en el README («Variables de entorno»). Imprescindibles:
- `SESSION_SECRET`, `LBANK_API_KEY`, `LBANK_API_SECRET`;
- `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `RESEND_API_KEY`;
- `REPORT_TO`: email del dueño, para el informe y los avisos;
- `BINGX_API_KEY` y `BINGX_API_SECRET`: para BingX.

## 6. Repositorio y ramas

- `main`: lo publicado en GitHub Pages.
- `claude/registro`: rama de trabajo.
- `legal`: páginas legales sin publicar.
- `.github/workflows/pruebas.yml`: `npm test` y `.min` al día en cada push, y `npm run test:web` (la web en Chromium, carpeta `test-web/`).
- `.github/workflows/vigilancia.yml`: vigilancia externa cada 30 min.
