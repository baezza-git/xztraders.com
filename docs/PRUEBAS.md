# Pruebas

## 1. Pruebas automáticas (`npm test`)

- `node --test` con todos los archivos de `test/`: unas 250 pruebas que tardan pocos segundos.
- Se ejecutan también en GitHub Actions (`.github/workflows/pruebas.yml`) en cada push, y en el build de Netlify. Ahí, además, se comprueba que `main.min.js` y `styles.min.css` están al día.
- **No pueden llamar a internet.** Cada módulo recibe un `fetchImpl` falso; las cuentas usan `memoryAccounts()`, los contadores `memoryStats()` y los almacenes son `Map` en memoria.

| Archivo | Qué prueba |
| --- | --- |
| `api.test.js` | Acceso, panel, niveles, sesión, límites e historial (LBANK falso) |
| `cuentas.test.js`, `perfil.test.js` | Registro, verificación, contraseña, alias y foto |
| `cashback.test.js`, `solicitudes.test.js` | Cálculo del 10 % y solicitudes |
| `correos.test.js`, `informe.test.js`, `informe-job.test.js`, `estadisticas-admin.test.js` | Emails automáticos, informe y estadísticas |
| `afiliados.test.js`, `kickback.test.js`, `revenue.test.js`, `consulta.test.js`, `bingx.test.js` | Administración y exchanges |
| `vigilancia.test.js` | Registros (sin datos personales), `/api/salud`, `/api/error` y vigilancia (avisos, recordatorio y arreglo) |
| `seguridad.test.js` | Administración con 401, CORS, cabeceras, sin claves ni emails personales en el repo, CSP de todas las páginas, `noopener`, sin `innerHTML`/`eval` |
| `build.test.js` | El minificador |
| `scalping`, `intradia`, `heatmap`, `ciclo`, `ballenas`, `noticias`, `logros`, `frescura` | Mercado e indicadores |

Al añadir una función, añade su prueba en el archivo del tema. Para una ruta nueva, prueba también: 401 sin sesión (si es privada), 405 con otro método y que no devuelve detalles en los errores.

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

Playwright y Chromium ya están instalados en el entorno: `require('playwright')` con `NODE_PATH=$(npm root -g)`. Pon los scripts en el scratchpad, no en el repo.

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
