# Pruebas

## 0. La regla: todo con pruebas y registros

**Cada funcionalidad y cada cambio que pida el dueño lleva sus pruebas, exhaustivas, y sus registros (logs), en el mismo commit.** Sin pruebas ni registros no está terminado. Las pruebas evitan que un cambio rompa otra cosa sin que nadie lo vea; los registros dicen qué ha fallado en producción para arreglarlo (lo pidió el dueño el 29-12-2026).

**Registros (lo comprueba `test/logs-y-pruebas.test.js` en todo el proyecto):**
- Servidor: `log('info'|'aviso'|'error', 'evento', datos)` de `src/log.js` (nunca `console.*`). Web: `logWeb('dónde', err)` en `main.js`; `logAdm('dónde', err)` en `admin.js` (van a `POST /api/error`, tipo «capturado»).
- Ningún `catch` ni `.catch(...)` se traga un fallo: lo registra, lo relanza (`throw`) o lleva `// sin log: motivo` (tres palabras o más: por qué no hace falta, p. ej. «blobs.js ya lo registra», «almacenamiento del navegador (privado o lleno)», «se registran juntos al final (ranking_incompleto)»). Leer el cuerpo de una respuesta (`.json().catch`) no cuenta: el fallo se ve en el código HTTP.
- Cada evento nuevo, con su fila en la tabla «Registros» de `docs/OPERACIONES.md`: qué función, qué nivel y qué significa.
- Cada archivo de código (`src/`, `netlify/functions/`, `assets/js/`, `scripts/`) sale en alguna prueba de `test/` o `test-web/`.
- Prueba también el registro: que el fallo deja su `log(...)` con los datos útiles y sin emails ni claves.

Antes del commit, repasa esta lista:

1. **Lo normal:** que funciona como se pidió (con los datos de un socio real de ejemplo).
2. **Los bordes:** vacío, cero, el máximo, el mínimo, fechas límite (cambio de día de LBANK a las 00:00 UTC+8, de mes, de hora en Madrid).
3. **Los fallos de fuera:** LBANK, BingX, Supabase o Resend caídos, lentos o con respuestas raras. La web no se rompe y queda un `log('error'|'aviso', …)` (o `logWeb` en la web) explicado en `docs/OPERACIONES.md`.
4. **La seguridad:** sin sesión → 401; otro método → 405; datos mal formados → 400 sin detalles; un socio no ve datos de otro; sin emails ni claves en los registros.
5. **La web:** si cambia una página o `main.js`, un test en el navegador (`test-web/`) que haga lo que haría el socio (hacer clic, rellenar, ver el resultado) en móvil y escritorio.
6. **Las reglas del dueño:** si el cambio toca textos, que `test/web.test.js` las siga cumpliendo (y añade la regla nueva si el dueño da una).
7. **Que el test falla sin el cambio:** estropéalo a propósito un momento y mira que el test se pone rojo. Un test que nunca falla no sirve.

Si encuentras un fallo, primero el test que lo reproduce (rojo) y luego el arreglo (verde).

## 1. Pruebas automáticas (`npm test`)

- `node --test test/*.test.js`: unas 600 pruebas que tardan pocos segundos.
- Se ejecutan también en GitHub Actions (`.github/workflows/pruebas.yml`) en cada push, y en el build de Netlify. Ahí, además, se comprueba que `main.min.js` y `styles.min.css` están al día.
- **No pueden llamar a internet.** Cada módulo recibe un `fetchImpl` falso; las cuentas usan `memoryAccounts()`, los contadores `memoryStats()` y los almacenes son `Map` en memoria.

| Archivo | Qué prueba |
| --- | --- |
| `api.test.js` | Acceso, panel, niveles, sesión, límites e historial (LBANK falso). También el hueco de medianoche: ayer sigue contando hasta que `/trade/user` lo trae, solo ayer, cada socio lo suyo, sin borrar si LBANK falla, sin almacén o con el almacén roto |
| `telegram.test.js` | Telegram del socio (opcional): limpiar (@, t.me, reglas de Telegram), guardar con el alias o en Mi perfil, quitar, errores sin guardar nada, demo/sin sesión, fallo de la base de datos registrado, nunca en el Ranking, sí en la administración, la columna de Supabase, que la web limpia igual que el servidor y el informe diario (junto a cada socio, la lista con enlaces, escapado, y la columna del Excel del cashback) |
| `cuentas.test.js`, `perfil.test.js` | Registro, verificación, contraseña, alias (no se repite entre socios, sin distinguir mayúsculas: `alias_taken`; índice único en Supabase) y foto |
| `cashback.test.js`, `solicitudes.test.js` | Cálculo del 10 % y solicitudes |
| `correos.test.js`, `correos-prueba.test.js`, `informe.test.js`, `informe-job.test.js`, `dinero.test.js`, `mercado-dia.test.js`, `estadisticas-admin.test.js` | Emails automáticos, informe y estadísticas |
| `panel-admin.test.js` | Panel de administración (`/api/admin/panel`): periodo día/semana/mes (lunes a domingo, fin de mes, cambio de año, fechas malas o futuras), totales, lo del periodo, volumen por socio (hoy, con lo que falta de la semana), BingX por días y su rango, sin ranking o almacén caído, caché, solo admin |
| `afiliados.test.js`, `kickback.test.js`, `revenue.test.js`, `consulta.test.js`, `bingx.test.js` | Administración y exchanges. `consulta.test.js` también «Le devolvió LBANK»: un solo día y ese socio, días aún sin pagar, páginas, fallos de LBANK, caché, sin tiempo y días o UID malos |
| `funciones.test.js` | Las funciones de Netlify (`netlify/functions/*.mjs`): horarios, clave de los cron, sin configuración, corte tras 5 fallos seguidos del exchange, alertas de vigilancia, `blobs.js` |
| `fallos-externos.test.js` | LBANK y BingX caídos o con respuestas raras, sesiones manipuladas o caducadas, revenue con fallos parciales, visitas que fallan |
| `ranking.test.js` | Ranking semanal: la semana de LBANK, alias o UID con asteriscos (nunca entero), quién entra (LBANK, confirmados, sin master, un UID una vez, sin emails), el cálculo con LBANK (despacio, reintento, fallos, sin tiempo, LBANK caído sin pisar lo bueno, cifras raras), lo que ve cada socio (puesto, lo que falta, top 50, otra semana, atrasado), `/api/ranking` (sesión, solo GET, origen, caché de 1 min, Blobs caído) y la tarea de cada hora (horario, clave). Rango de trader: los cortes (V a I, Maestro y Leyenda sin divisiones), que cuadran con los niveles, el acumulado (alta en LBANK la primera vez, luego solo desde ayer; con la semana de tradeTotalNew), si falla se queda el de antes y nunca baja, fuera del equipo sin consultas, sin fecha de alta 90 días, el lunes el rango sigue, y que el acumulado no sale (solo el nombre del rango). Fotos: quién tiene foto, la clave sin id, `/api/ranking/foto` (sesión, clave, solo del top, 10 min en memoria, foto borrada, método y origen) |
| `directo.test.js` | `/api/directo`: leer la pestaña «Directos» de YouTube (en emisión, programados, emitidos, formato antiguo, página cambiada), vídeos con formato raro, caché de 2 min, YouTube caído (nunca «EN DIRECTO» falso, un aviso cada 30 min), solo GET y solo desde nuestra web |
| `velas.test.js` | `/api/mercado/velas`: sesión y depósito, monedas, temporalidades y páginas permitidas, 300 + páginas de 100 en orden con el volumen en USDT, velas rotas, caché, y OKX caído, vacío o sin JSON |
| `embudo.test.js` | Registro guiado: cada paso con su exchange, errores por código, «vuelve», «confirmado» solo desde el servidor, bots, el resumen (% que sigue, dónde se queda la gente) y cómo sale en el informe y en la administración |
| `vigilancia.test.js` | Registros (sin datos personales), `/api/salud`, `/api/error` y vigilancia (avisos, recordatorio y arreglo) |
| `seguridad.test.js` | Administración con 401, CORS, cabeceras, sin claves ni emails personales en el repo, carpetas internas fuera de la web, CSP de todas las páginas, `noopener`, sin `innerHTML`/`eval` |
| `web.test.js` | La web sin navegador: enlaces internos que existen, enlaces de referido exactos, misma versión en todas las páginas, `lang`/título/viewport, `data-page` único, la app (manifest) y **las reglas de contenido del dueño** (sin «Recomendado», copy trading, torneo, ranking, racha, «del volumen»; con «No es un pago» y «no es una recomendación de inversión»; registro sin exchange elegido; marketing de exchanges solo en privado) |
| `intradia.test.js` | Además: cada ruta de `API_ROUTES` está en `netlify/functions/api.mjs` y al revés |
| `logs-y-pruebas.test.js` | **La regla de registros y pruebas en todo el proyecto**: ningún `catch` callado (registra, relanza o «sin log: motivo»), cada evento explicado en `docs/OPERACIONES.md`, niveles válidos, sin `console.*` en `src/`, y cada archivo de código con pruebas. El buscador de `catch` está en `test/helpers/catches.js` |
| `demo.test.js` | Cuenta de demostración (PACOMASTER): el UID con espacios o minúsculas, nivel máximo, siempre los mismos datos, sin la comisión de hoy |
| `scripts.test.js` | `scripts/check-uid.mjs`: sin UID o sin claves dice qué falta y no llama a LBANK |
| `calendario.test.js` | Lista rápida del calendario (respaldo de Investing): solo EE. UU. e importancia alta, traducida, media hora de caché, si la fuente falla la de antes o 503, registros, y la ruta (sesión, depósito, GET, origen) |
| `build.test.js` | El minificador |
| `scalping`, `intradia`, `heatmap`, `ciclo`, `ballenas`, `noticias`, `logros`, `frescura` | Mercado e indicadores |

Al añadir una función, añade su prueba en el archivo del tema, y sus registros (ver §0). Para una ruta nueva, prueba también: 401 sin sesión (si es privada), 405 con otro método y que no devuelve detalles en los errores.

## 1 bis. Pruebas en el navegador (`npm run test:web`)

La web de verdad en Chromium, con la API local en memoria. Tardan ~1 min. **No van en `npm test`** (el build de Netlify no tiene navegador); GitHub Actions las ejecuta en cada push (trabajo «navegador»).

```bash
NODE_PATH=$(npm root -g) npm run test:web     # aquí Playwright ya está instalado
```

| Archivo | Qué prueba |
| --- | --- |
| `test-web/cashback-correo.test.mjs` | Administración, Cashback: al aprobar, el socio recibe el correo «Cashback aprobado» y el panel lo dice; si el correo falla, queda aprobado y avisa; sin email, lo dice; rechazar no manda nada; en el móvil, sin desbordes. (El texto del correo y el servidor: `test/solicitudes.test.js`) |
| `test-web/escala.test.mjs` | Gráficos con velas (Intradía 1H, Scalping 1MIN, Volume Profile, Fibonacci, EMA 200): tras estirar la columna de precios en BTC y pasar a SOL, las velas de SOL se ven (la escala se ajusta sola); y de vuelta a BTC también |
| `test-web/bonos.test.mjs` | Bonos: los 3 de LBANK con su enlace, el que acaba antes primero, días que quedan y fin; «Último día»; se quitan solos al terminar; sin bonos, mensaje; si falla al pintar, aviso sin romper la página; sin palabras quitadas; móvil 320 y 390 px sin desbordes; «HOT» en el menú (escritorio y «Más» del móvil) solo mientras haya alguno |
| `test-web/menu.test.mjs` | Menú: «Herramientas» (antes «Mercado») plegable en el lateral: cerrado de entrada, abre y cierra, se recuerda entre páginas y al recargar, abierto en sus páginas, con el teclado, con el almacenamiento lleno; en el móvil, el botón y su panel dicen «Herramientas» y los nombres de la barra caben en 320, 360, 390 y 430 px; «Grupo Privado» (antes «Grupo Señales») en el lateral, en «Más» y en el título de su página |
| `test-web/verificado.test.mjs` | Aviso de verificado arriba, al lado de YouTube: LBANK y BingX verificados (sin enlace), sin verificar con el nombre del exchange en ámbar (3 motivos y BingX, enlace a la verificación), demo sin aviso; el enlace lleva a «Ya me he registrado» a la vista; al verificarse pasa solo a verificado; cabe con la foto en 320, 360, 390 y 430 px y en escritorio |
| `test-web/dibujos.test.mjs` | Dibujos en los gráficos XZ (Scalping e Intradía): la barra (y oculta en la pestaña TradingView); cada herramienta dibuja y se guarda (tendencia arrastrando, rectángulo con clic y clic, horizontal, vertical, Fibonacci, medir, pincel, texto sin HTML) y se ve en el lienzo; dibujando, ni el gráfico ni la página se mueven; elegir con clic, color, Supr, deshacer, borrar todo (pregunta), Escape; por página, moneda y temporalidad y tras recargar; lo guardado roto (se registra) o tocado a mano se limpia; con el dedo; sin desborde en móvil, 320 px y escritorio; y el nombre «Scalping 1MIN» en el menú (entero), el título y la pestaña |
| `test-web/calendario.test.mjs` | Calendario: Investing carga; si se cuelga, 3 intentos (dirección nueva cada vez), pasa sola a la lista rápida, lo dice y lo registra; «↻ Recargar»; la lista por días (próxima, pasadas, sin HTML, semana vacía, vieja, servidor caído); sin desborde en móvil, 320 px y escritorio |
| `test-web/paginas.test.mjs` | Todas las páginas, en móvil y escritorio: sin errores de JavaScript, sin archivos que falten, sin desborde lateral, sin redirigir (las de socio, con sesión) |
| `test-web/recorridos.test.mjs` | Registro guiado completo (LBANK y BingX, UID mal, email, confirmar y entrar), acceso con contraseña mal y bien, páginas de socio sin sesión o caducada, tarjeta de cashback de Inicio (sin pedir, pendiente, aprobado, BingX), solicitar cashback, páginas bloqueadas sin depósito, alias del perfil, administración (master sí, socio no), calculadora de la portada, visitas y errores de la web |
| `test-web/empezar-vuelve.test.mjs` | Registro guiado: al volver a entrar por el enlace (otra visita u otra pestaña) siempre sale el paso del exchange sin ninguno elegido; con la cuenta ya creada empieza por el principio; `?ex=` manda; una recarga sigue donde estaba; lo guardado roto no rompe nada (móvil y escritorio) |
| `test-web/alias-popup.test.mjs` | Popup «Elige tu alias»: sale sin alias (texto del Ranking, foco, diálogo), guardar (servidor y menú; no vuelve), alias de otro socio aunque cambien mayúsculas (también en Mi perfil), alias no válido sin llamar al servidor, Telegram opcional (se guarda con el alias, vacío no toca nada, mal sin llamar al servidor) y en Mi perfil (ver, cambiar, quitar), «Ahora no» y las 24 h, Escape/X/fuera, no sale con alias, demo ni master, cabe en móvil, 320 px y escritorio. Los socios de prueba (`memberAccount`) llevan alias por defecto para que el popup no tape otras pruebas |
| `test-web/rango.test.mjs` | Rango de trader en el panel de inicio (texto, lo que falta, enlace al ranking, Plata III, Leyenda, sin volumen no sale) y en Mi perfil (debajo del alias, móvil y escritorio). Fotos de perfil en el ranking (podio y lista; sin foto o borrada, la inicial; nunca el id de la cuenta; foto rara o servidor caído, la inicial) |
| `test-web/deposito.test.mjs` | Depósito pendiente: «La forma más fácil: envía USDT o USDC desde otro exchange» destacado en el paso 2 (Inicio, página bloqueada, tarjeta del siguiente paso), los pasos con el nombre del exchange (LBANK y BingX), no sale con el depósito hecho ni sin cuenta verificada, cabe en 320 px y escritorio |
| `test-web/admin-panel.test.mjs` | Administración, Resumen y Socios: se abre primero, cifras, Día/Semana/Mes, ‹ ›, Hoy y fecha, filtros con número, búsqueda, orden, «Ver en Socios», Excel (CSV con «;», sin fórmulas, sin la master), servidor caído, móvil y 320 px (tarjetas, nada cortado) |
| `test-web/primera-operacion.test.mjs` | Primera operación de futuros: «Guía rápida» con 5 pasos (primero Spot → Futuros, textos cortos) en el paso 3 (Inicio e Indicadores), riesgo y «No es una recomendación de inversión», LBANK y BingX, no sale si ya ha operado, sin depósito sale la del depósito, cabe en 320 px |
| `test-web/ranking.test.mjs` | Ranking: la pestaña (escritorio con HOT y «Más» del móvil); desde la API local, podio (2.º-1.º-3.º, el 1.º más alto), lista, tu puesto y lo que te falta, cuenta atrás, nunca el UID entero; el 1.º, sin operar, semana vacía, socio de BingX, lo que falta hacia arriba, millones en «M», nombres con HTML como texto, servidor caído, sesión caducada, atrasado; «Premios en USDT próximamente», barra y meta del podio; animaciones (podio 3.º→2.º→1.º, cifras que cuentan hasta la exacta, barra que crece, sin repetir al actualizar, nada con «reducir movimiento», cuenta atrás roja el último día); sin salirse en móvil, 320 px y escritorio. Cifras en «Vol. Trading» (ninguna en USDT); rango debajo de cada alias, «Tu rango», «Rangos de trader», rango raro → «Sin rango». |
| `test-web/directo.test.mjs` | Área de socios: sin buscador (ni Ctrl+K); «YouTube» con su logo (al canal) o «EN DIRECTO» rojo (al directo), en móvil, 320 px y escritorio sin salirse; en otras páginas; servidor caído o enlaces raros → «YouTube»; se actualiza al volver a la pestaña y cada 2 min |
| `test-web/admin-uid.test.mjs` | «Consultar UID» de la administración: las tablas caben enteras en el móvil (también a 320 px) y en el escritorio, con el día, el volumen, la comisión, el 10 % y «Le devolvió LBANK» (verde, rojo con lo que falta o «—»), pedido de 5 en 5 días |
| `test-web/cashback-hora.test.mjs` | La hora del pago del cashback (10:02 de China): «3:02» en invierno y «4:02» en verano en la portada (también los días del cambio de hora), la página de cashback y la tarjeta de Inicio; nunca «4:00» |
| `test-web/velas.test.mjs` | Volume Profile, Fibonacci y EMA 200 con todas las monedas (también «Más monedas»): cada una con sus precios y desde nuestro servidor; si falla, desde OKX; si fallan los dos, aviso con la moneda, sin cifras de la anterior y aviso al servidor; cambios rápidos de moneda; el móvil |
| `test-web/embudo.test.mjs` | El registro guiado como una persona: lo que se apunta en cada paso (LBANK y BingX, enlace o «ya tengo», errores, vuelve, confirmación), que los navegadores automáticos no cuentan y la administración (también que la tabla cabe en el móvil) |
| `test-web/logs-web.test.mjs` | Registros de la web: `logWeb` manda los fallos capturados (tipo «capturado») y no los de red, los códigos de la API, los repetidos, más de 5 por página ni desde robots; una respuesta rota del ranking queda registrada; `logAdm` en la administración (sin email ni contraseña); el fondo animado de la portada carga sin errores |
| `test-web/ayuda.mjs` | Arranca la web y la API local en puertos libres; `newPage()`, `memberToken()`, `memberAccount()`, `overflow()` |

Para una página o un botón nuevos: añade el recorrido en `recorridos.test.mjs` (o un archivo nuevo `test-web/<tema>.test.mjs`). Las páginas nuevas entran solas en `paginas.test.mjs`.

## 2. Probar la web en el navegador

Hacen falta dos servidores en segundo plano:

```bash
python3 -m http.server 8766 --directory /ruta/al/repo   # la web en http://localhost:8766
node scripts/api-local.mjs                              # la API local en http://localhost:8787
```

`scripts/api-local.mjs` es el handler de producción con todo en memoria:
- LBANK es falso: nadie es socio, salvo `LBA000SOCIO` si existe `<tmp>/xz-socio.flag`.
- Los emails salen en la consola, y el último queda en `<tmp>/xz-ultimo-email.json` con su enlace.
- Una cuenta cuyo email empieza por `master` es la de administración.

Playwright y Chromium ya están instalados en el entorno: `require('playwright')` con `NODE_PATH=$(npm root -g)`. Para mirar algo a mano o hacer capturas, pon los scripts en el scratchpad; lo que deba comprobarse siempre, como test en `test-web/`.

### Esquema de un script

```js
const { chromium, devices } = require('playwright');
const { createSession } = await import('/ruta/al/repo/src/session.js');
// Sesión de socio sin pasar por el login (mismo SESSION_SECRET que la API local):
const now = Date.now();
const stats = { exchange: 'lbank', since: now - 90 * 864e5, deposit: { ok: true, amount: 150 }, deposited: true,
  lifetime: 25000, month: 3000, previousMonth: 5000, week: 800, monthDays: [], complete: true, tierId: 'none', lastTrade: now - 2 * 864e5 };
const token = createSession({ uid: 'LBA000TXT', at: now, stats, acc: 'a1' }, 'x'.repeat(40), now, 12);

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 }); // o { viewport: { width: 1280, height: 900 } }
// La web llama a la API de producción: redirígela a la local.
await ctx.route(/xztraders-socios\.netlify\.app\/api\//, async (r) => {
  const u = new URL(r.request().url());
  try { await r.fulfill({ response: await r.fetch({ url: 'http://localhost:8787' + u.pathname + u.search }) }); } catch { await r.abort(); }
});
await ctx.route(/^https?:\/\/(?!localhost|xztraders-socios)/, (r) => r.abort()); // nada de fuera
await ctx.addInitScript((t) => localStorage.setItem('xz_socio', t), token);
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:8766/socios/'); await p.waitForTimeout(1500);
const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
await p.screenshot({ path: '/scratchpad/shots/x.png' });
```

### Qué comprobar siempre

- Sin errores (`pageerror`) y sin desborde horizontal, en móvil (iPhone 13) y en escritorio (1280×900).
- Capturas que vaya a ver el dueño: `deviceScaleFactor: 2`. Las que solo miras tú: 1.
- Para capturas de página entera, baja por la página antes: las secciones aparecen con animación.

### Trampas

- **CSP:** `page.addStyleTag` y los estilos en línea fallan. Usa `newContext({ bypassCSP: true })` o `el.style.setProperty(...)`.
- **Orden de las rutas:** en Playwright, la última `ctx.route` registrada se aplica primero. Si una ruta concreta tiene que ganar a la general, regístrala después.
- Para cambiar lo que devuelve `/api/me` (por ejemplo, `profile.cashback`), modifica el JSON de la respuesta en la ruta. No lo metas en el token: rompe `/api/me`.
- `navigator.webdriver` es `true` en Playwright, así que no se mandan visitas ni errores de la web. Para probar el reporte de errores: `addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }))`.
- Las rutas `?ex=` de `/empezar/` empiezan en el paso 1: no hay botón del paso 0.

## 3. Probar contra producción (solo lectura)

```bash
curl -s https://xztraders-socios.netlify.app/api/salud
curl -s -o /dev/null -w '%{http_code}' https://xztraders-socios.netlify.app/api/admin/revenue   # 401
```

Supabase (solo `select`, con `mcp__Supabase__execute_sql` en el proyecto `ivzcjmunmokzqvjgbwbi`). No muestres emails de socios en el chat.

```sql
select evento, nivel, count(*) from public.registros where ts > now() - interval '24 hours' group by 1, 2 order by 3 desc;
select clave, valor from public.estadisticas where dia = current_date order by valor desc;
```
