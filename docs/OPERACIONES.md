# Operación diaria de xztraders.com

Este documento explica qué hace el sistema por su cuenta cada día, dónde se ven los registros (logs), qué trae el informe diario y qué hacer cuando algo falla.

## Mapa rápido

| Pieza | Dónde está | Qué hace |
| --- | --- | --- |
| Web (portada, acceso, área de socios) | GitHub Pages, rama `main` | Páginas estáticas. Se publican al subir a `main` (tarda 1 o 2 minutos) |
| API de socios | Netlify, proyecto `xztraders-socios` | `netlify/functions/api.mjs` → `src/handler.js` |
| Tareas automáticas | Netlify (funciones programadas) | Ver «Tareas de cada día» |
| Cuentas de socio, contadores y registros | Supabase, proyecto «XZ TRADERS» | Tablas `socios`, `estadisticas` y `registros` (`supabase/socios.sql`) |
| Vigilancia | Netlify (cada hora) y GitHub Actions (cada 30 min) | Ver «Vigilancia: si algo se cae» |
| Emails | Resend, remitente `no-reply@xztraders.com` | Confirmar email, cambiar contraseña, emails automáticos e informe diario |
| Datos de trading | API de afiliados de LBANK y de agentes de BingX | Si es socio, depósito y volumen de cada UID |

Netlify no está conectado a GitHub: cada cambio del servidor se publica a mano (ver «Publicar»).

## Tareas de cada día

Las horas de Netlify van en UTC. En Madrid son +1 h en invierno y +2 h en verano.

| Hora (Madrid, invierno) | Tarea | Archivo | Qué hace |
| --- | --- | --- | --- |
| 08:37 | **Informe diario** | `netlify/functions/informe-cron.mjs` → `informe-job.mjs` → `src/informe.js` | Manda a `REPORT_TO` el resumen del día anterior (ver «Informe diario»). Antes pregunta al exchange por el UID de los registros de los 2 últimos días (`checkNewUids`: hasta 12, uno cada 2,5 s, 60 s como mucho): en «Registros ayer» sale ✓ Validado, ✓ Validado · con depósito, ✗ No es referido, ✗ Referido de otro o Sin comprobar (si no dio tiempo, lo que vio la revisión de correos). Desde el 29-12-2026 también: **Dinero de los socios ayer** (`src/dinero.js`): quién **perdió o ganó dinero operando** y las **posibles liquidaciones** (perder el 50 % o más) de tus socios, depósitos de ayer (💰 los de 1000 USDT o más), saldo total, posibles retiradas (bajó el saldo sin operar), **Más volumen ayer** y el precio de BTC, ETH y SOL (`src/mercado-dia.js`). LBANK y BingX no dan por la API ni las ganancias/pérdidas, ni las liquidaciones, ni las retiradas de los invitados: se **estima** con el saldo (spot + futuros en LBANK, `balanceVolume` en BingX) de este informe y del anterior (`v1/informe/saldos`), menos lo depositado entre medias, en los que operaron (volumen de ayer u hoy). Si además retiraron, la pérdida sale más grande. **Liquidaciones estimadas**: las de ayer, las acumuladas del mes y una tabla día a día; cada informe guarda el resumen de su día en `v1/informe/liquidaciones` (100 días; repetir el informe no cuenta dos veces). Unas 2 consultas a LBANK por socio, una cada 2,5 s (5 min como mucho) |
| 17:07 | **Revisión de socios y emails automáticos** (1.ª pasada) | `correos-cron.mjs` → `correos-job.mjs` → `src/correos.js` | Revisa con el exchange cada cuenta confirmada, apunta su fase y manda el email que le toque |
| 18:07 | **Revisión de socios** (2.ª pasada) | Los mismos | Solo revisa las cuentas que no dio tiempo a ver en la primera |
| Cada hora (:23) | **Vigilancia** | `netlify/functions/vigilancia-cron.mjs` → `src/vigilancia.js` | Comprueba web, API, base de datos, correo, tareas y errores. Si algo falla, email a `REPORT_TO`. A las 05:23 borra los registros de más de 30 días |
| Cada 30 min | **Vigilancia desde fuera** | `.github/workflows/vigilancia.yml` (GitHub Actions) | Si la web o la API no responden, abre una incidencia «Caída» en GitHub (te llega por email) y la cierra cuando vuelve |
| Siempre | **Contadores** | `src/estadisticas.js` | Cada visita, registro, entrada, email y error suma en la tabla `estadisticas` |

Fuera de horario, todo lo demás pasa cuando alguien usa la web: entrar, registrarse, el panel que se actualiza cada 5 minutos (3 minutos si el UID está pendiente), etc.

### Revisión de socios y emails automáticos

Fases y calendario: README, «Emails automáticos según la fase del socio». En resumen:

1. Coge las cuentas confirmadas que no son master ni están dadas de baja, primero las que llevan más tiempo sin revisar.
2. A cada una le pregunta al exchange (la misma comprobación que al entrar). Va de una en una, con 6 s de pausa por el límite de LBANK (5 consultas cada 10 s).
3. Apunta la fase en `socios.mail_stage`. Si ha cambiado, guarda la anterior en `mail_stage_prev` y la hora en `mail_changed_at`.
4. Si toca email y han pasado 2 días desde el último, lo manda y suma `mail_step`.
5. Para tras 12 minutos. Las cuentas que falten van primero en la segunda pasada o al día siguiente. Con unas 100 cuentas por pasada, hay sitio para unas 200 al día.
6. Si 5 cuentas seguidas no se pueden comprobar (el exchange no responde), corta y lo deja para el día siguiente.

### Informe diario

Llega cada mañana a `REPORT_TO`. El asunto lleva ⚠️ si hay algo que revisar. Trae:

- **Revisar / Todo en orden:** alertas de las tareas automáticas (lista abajo).
- **Socios:** total, sin confirmar el email, registros de ayer, cuántos confirmaron y cuántos entraron.
- **Embudo:** cuántos han depositado y han operado (y cuántos nuevos ayer), inactivos.
- **Socios por fase y por exchange.**
- **Cambios de fase de ayer** (alias, email, Telegram si lo dio, exchange y UID; de qué fase a cuál). Cada socio sale así en todo el informe (también en dinero, depósitos y volumen).
- **Registros de ayer** (email, UID y si confirmó el email).
- **Inactivos:** socios con 30 días o más sin operar, con los días.
- **Telegram de los socios:** cuántos lo han dado y la lista (alias o email, exchange, UID y su @usuario con enlace para escribirle). Solo socios confirmados, sin la master; hasta 40 (el resto, en la administración).
- **Emails enviados ayer:** confirmación, contraseña y cada email automático, bajas, y el límite de Resend.
- **Solicitudes de cashback:** pendientes por aprobar, nuevas de ayer, aprobadas y rechazadas. Si hay alguna solicitud, lleva adjunto el Excel `cashback-solicitudes-AAAA-MM-DD.xlsx` con dos hojas: «Pendientes» (las más antiguas primero) y «Todas». Columnas: estado, fecha de la solicitud, email, Telegram (enlace t.me), UID de LBANK, depósito, volumen de la semana, del mes, del mes anterior y total, última operación, socio desde, revisado, cashback desde y de cuándo son los datos.
- **Visitas de ayer:** visitas (llegadas desde fuera), páginas vistas (web y socios), últimos 7 días y las 10 páginas más vistas.

No cuenta la cuenta master. Las fases salen de la última revisión con el exchange (la de las 17:07).

**Alertas que puede traer y qué hacer:**

| Alerta | Qué significa | Qué hacer |
| --- | --- | --- |
| La revisión diaria de correos no se ejecutó | No hay pasadas de `correos-job` del día | Mirar los registros de `correos-cron` y `correos-job` en Netlify. Comprobar que el último despliegue está bien |
| No pudo comprobar N cuentas con el exchange | LBANK o BingX no respondió o dio error | Si es un día suelto, nada: se reintenta. Si se repite, mirar el evento `correos_sin_comprobar` y la API de LBANK |
| No dio tiempo a revisar N cuentas | Más de ~200 cuentas | Añadir más pasadas en `correos-cron.mjs` (`schedule`) |
| Resend no envió N emails | Fallo de Resend (clave, dominio o límite) | Panel de Resend → Logs. Comprobar `RESEND_API_KEY` y el dominio |
| La API devolvió N errores del servidor | Respuestas 5xx (la lista dice en qué ruta) | Registros de la función `api`, evento `api_error` y el mensaje anterior |
| Errores inesperados en la API | Un fallo de código | Evento `api_inesperado`: trae el mensaje. Hay que arreglarlo |
| Cerca del límite gratis de Resend | 80 o más emails en un día (el plan gratis permite 100 al día y 3.000 al mes) | Subir de plan en Resend |
| N socios llevan más de 2 días sin revisar | Alguna cuenta se queda siempre fuera (los recién llegados no cuentan: se miran desde que se registraron) | Ver `correos_sin_comprobar` con ese id de cuenta |
| N emails de la web no se pudieron enviar | Resend falló al mandar un email de verificación, contraseña… | Evento `email_fallo` (trae el asunto y el error). Panel de Resend → Logs |
| La web tuvo N errores de JavaScript | Fallos en el navegador de los socios | Evento `web_error` (página, mensaje, archivo y línea). Si se repite el mismo, hay que arreglarlo |
| La vigilancia vio algo caído | Alguna comprobación de cada hora falló | Evento `salud_alerta` (lista `problemas`). Ya te llegó un email en su momento |
| La vigilancia no se ejecutó ayer | La función `vigilancia-cron` no corrió | Netlify → Functions → vigilancia-cron. Comprobar el último despliegue |

## Registros (logs)

Todo el servidor escribe una línea JSON por suceso (`src/log.js`), con `ts` (hora), `nivel` (`info`, `aviso` o `error`) y `evento`. No se registran emails, contraseñas ni tokens: solo ids de cuenta, códigos y números. Por si acaso, `log()` limpia todo: un email sale como `[email]` y un token o clave como `[oculto]` (lo comprueban las pruebas).

Dónde verlos:

1. **Netlify** (todo, unos días): proyecto `xztraders-socios` → Logs → Functions → elegir la función y buscar el texto, por ejemplo `"evento":"correos_fin"` o `"nivel":"error"`.
2. **Supabase, tabla `registros`** (30 días): los errores, avisos, emails (enviados y fallidos), errores de la web, la vigilancia y el informe. Las visitas normales no se guardan aquí.

```sql
-- Errores y avisos de las últimas 24 h, agrupados
select evento, nivel, count(*) from public.registros
where ts > now() - interval '24 hours' and nivel <> 'info' group by 1, 2 order by 3 desc;
-- Emails de hoy (enviados y fallidos)
select ts, evento, datos->>'tipo' tipo, datos->>'asunto' asunto, datos->>'error' error
from public.registros where evento like 'email_%' and ts > current_date order by ts desc;
```

| Evento | Función | Nivel | Qué cuenta |
| --- | --- | --- | --- |
| `correos_cron` | correos-cron | info / error | El cron lanzó la revisión (`estado` 202 = bien) |
| `correos_inicio`, `correos_fin` | correos-job | info / aviso | Inicio y resumen: revisadas, enviados por tipo, cambios de fase, errores, segundos |
| `correos_sin_comprobar` | correos-job | error | Cuenta que el exchange no pudo comprobar (`cuenta`, `exchange`, `error`) |
| `correos_cortado` | correos-job | error | Cortó tras 5 fallos seguidos del exchange |
| `correos_envio_fallo` | correos-job | error | Resend no envió un email automático |
| `correos_sin_tiempo` | correos-job | aviso | Quedaron cuentas sin revisar |
| `correos_apagado` | correos-job | aviso | `CORREOS_OFF` está puesto |
| `correos_sin_clave`, `correos_sin_config` | correos-job | aviso / error | Llamada sin la clave interna, o faltan Supabase o Resend |
| `informe_cron` | informe-cron | info / error | El cron lanzó el informe (`estado` 202 = bien) |
| `informe_enviado` | informe-job | info / aviso | Informe mandado (`dia`, `socios`, `alertas`) |
| `dinero_socios` | informe-job | info / aviso | Dinero de los socios para el informe (`socios`, `leidos`, `depositos`, `grandes`, `bajadas`, `fuera_del_equipo`, `fallos`, `sin_tiempo`). `dinero_socio_fuera` (info): un UID de BingX que no es referido tuyo; se salta y no cuenta como fallo. `dinero_socio_fallo`: un socio que el exchange no dio (sale en «Revisar»). Si dice «Invalid or expired timestamp» en BingX: la firma lleva una hora vieja (arreglado el 30-12-2026: cada consulta firma con la hora de ese momento) |
| `mercado_dia_precio_fallo` | informe-job | aviso | OKX no dio el precio de una moneda: el informe sale sin él |
| `informe_mes_fallo` | informe-job | aviso | No se pudieron guardar o sumar las liquidaciones del mes: el informe sale sin ellas |
| `informe_fallo`, `informe_sin_destino`, `informe_sin_config` | informe-job | error | No se pudo mandar, falta `REPORT_TO`, o faltan Supabase o Resend |
| `informe_sin_clave` | informe-job | aviso | Llamada sin la clave interna |
| `api` | api | info / aviso / error | **Cada petición**: `ruta`, `metodo`, `estado` y `ms` (sin IP ni datos). 5xx = error; 403 y 429 = aviso |
| `api_error` | api | error | Respuesta 5xx (`ruta`, `estado`) |
| `email_enviado`, `email_fallo` | api, correos-job, informe-job, vigilancia | info / error | **Cada email**: `tipo`, `asunto`, `ms` y, si falla, `error`. Nunca el destinatario. Los fallos suman `emails:fallo` |
| `web_error` | api (`POST /api/error`) | aviso | Error de JavaScript en el navegador de un socio: `pagina`, `mensaje`, `fuente`, `linea`, `tipo` (error, promesa o «capturado»: un fallo que la web capturó con `logWeb('dónde', err)` o, en la administración, `logAdm`; el mensaje empieza por el «dónde»). Como mucho 5 por página. «Velas sin cargar: ETH 15m (…)»: un gráfico no pudo cargar las velas ni de nuestro servidor ni de OKX. «dibujos guardados: …»: los dibujos que un socio guardó en su navegador estaban rotos; se empiezan de cero |
| `salud_ok`, `salud_alerta` | vigilancia-cron | info / error | Resultado de cada hora: `problemas`, `nuevos`, `arreglados` y los tiempos de la web y la API |
| `salud_aviso_fallo` | vigilancia-cron | error | No se pudo mandar el email de aviso (se reintenta en 1 h; la vigilancia de GitHub avisa aparte) |
| `salud_mal` | api (`/api/salud`) | aviso | La salud dio algo mal (`servicios`) |
| `registros_limpieza`, `registros_sin_guardar` | vigilancia-cron, todas | info / aviso | Limpieza de 30 días; no se pudo guardar en la tabla `registros` (quedan en Netlify) |
| `limite_bloqueado` | api | aviso | Alguien superó un límite (`ip`, `uid` o `uids`) |
| `lbank_ayer_puente`, `lbank_ayer_puente_sin_guardar` | api | info / aviso | Tras la medianoche de China, el volumen de ayer sale de lo guardado porque `/trade/user` aún no lo trae (unos 45 min). El aviso: no se pudo guardar lo de hoy (Blobs) |
| `lbank_fallo`, `bingx_fallo`, `lbank_cupo_agotado` | api | error / aviso | El exchange no respondió o dio error (`error`, `codigo`, `estado`) |
| `cuentas_fallo` | api | error | Supabase o Resend fallaron al registrar, entrar, etc. |
| `consulta_devuelto_fallo` | api | aviso | «Consultar UID»: LBANK no respondió lo que le devolvió a un socio un día (en la tabla sale «—») |
| `ranking_incompleto` | ranking-job | aviso | Algún socio no se pudo leer en LBANK (`fallos`; los que no están en tu equipo de LBANK no cuentan como fallo: `fuera_del_equipo`, sin volumen) o no dio tiempo (`sin_tiempo`): para esos se deja su cifra anterior de la semana. `rango_fallos`: socios cuyo volumen acumulado (rango de trader) no se pudo poner al día; se queda el rango de antes (nunca baja). Si LBANK falla con todos, no se pisa el ranking guardado. Si se repite cada hora, mira LBANK |
| `bingx_volumen_ok` / `bingx_volumen_incompleto` | ranking-job | info / aviso | Volumen de los socios de BingX para el panel de administración (cada hora, tras el ranking). `fallos`: socios que BingX no dio (se queda lo de antes); `sin_tiempo`: no cupieron, la hora siguiente. Sin los de fase «uid». Si se repite, mira BingX. `bingx_volumen_fallo` (error): falló entero |
| `ranking_fallo` / `ranking_cron` | ranking | error | La tarea del ranking no pudo arrancar (sin Supabase o sin claves de LBANK) o la llamada del cron no devolvió 202 |
| `ranking_lectura_fallo` | api | aviso | `/api/ranking` no pudo leer Blobs: enseña lo último leído o la semana vacía |
| `directo_fallo` | api | aviso | No se pudo leer la pestaña «Directos» de YouTube (caída o cambio de página). La web enseña «YouTube» (nunca «EN DIRECTO»). Como mucho un aviso cada 30 min. Si se repite días seguidos, YouTube cambió la página: revisar `parseLive` en `src/directo.js` |
| `mercado_fallo` | api | aviso | Una fuente de mercado no respondió (`fuente`: mapa, scalping, velas —con `moneda` y `tf`—, noticias…) |
| `config_falta_secreto` | api | error | Falta una variable de entorno (`secreto`) |
| `admin_login`, `admin_login_fallido` | api | info / aviso | Entradas a la administración |
| `cashback_solicitado`, `cashback_revisado` | api | info | Solicitudes de cashback (`cuenta`, `estado`; al aprobar, también `correo`: `enviado`, `fallo` o `sin_email`) |
| `api_inesperado` | api | error | Excepción no prevista (`error`) |
| `baja`, `alta` | api | info | Un socio se dio de baja o volvió a apuntarse (`cuenta`) |
| `estadisticas_fallo` | todas | aviso | No se pudo sumar un contador (Supabase). No rompe nada (`donde`: vigilancia, informe…) |
| `estadisticas_sin_leer` | api, informe-job | aviso | No se pudieron leer los contadores de un día (Supabase): esas cifras salen a 0 (`dia`) |
| `blobs_no_disponible`, `blobs_lectura_fallo`, `blobs_escritura_fallo` | todas | error | Netlify Blobs (los almacenes: volumen, límites, fotos, ranking…) no respondió (`almacen`). Lo que dependía de él sigue sin él |
| `salud_base_datos_fallo` | api (`/api/salud`) | aviso | La salud no pudo leer la base de datos (`error`) |
| `admin_uid`, `admin_uid_devuelto` | api | info | «Consultar UID» en la administración (`dias`) |
| `admin_exchange`, `admin_revenue`, `admin_kickback` | api | aviso | La administración pidió datos y algún exchange falló (`exchange`, `errores`). Salen también en pantalla |
| `afiliados_errores`, `afiliados_cuentas_sin_leer` | api | aviso | Pestaña de exchanges de la administración: lo que LBANK o BingX no dieron (`errores`), o no se pudieron leer las cuentas |
| `panel_ranking_sin_leer`, `panel_historial_sin_leer` | api | aviso | Panel de la administración: no se pudo leer el ranking o el historial de volumen de algún socio (`fallos`): esas cifras salen sin él |
| `revenue_errores` | api | aviso | Ingresos de la administración: lo que LBANK o BingX no dieron (`periodo`, `errores`) |
| `kickback_fallo` | api | aviso | «Comprobar el 10 %»: una parte que LBANK no dio (`parte`, `error`) |
| `bingx_deposito_sin_comprobar` | api, correos-job | aviso | BingX no dijo si un socio depositó: se vuelve a mirar más tarde |
| `lbank_comision_sin_comprobar`, `lbank_deposito_sin_comprobar`, `lbank_volumen_hoy_sin_comprobar` | api | aviso | LBANK no dio la comisión pagada, el depósito o el volumen de hoy de un socio: la web enseña lo último que se sabía |
| `consulta_depositos_fallo` | api | aviso | «Consultar UID»: LBANK no dio los depósitos |
| `cashback_datos_sin_guardar` | api | aviso | No se guardaron las cifras de una solicitud de cashback (Supabase) |
| `email_aviso_contrasena_fallo` | api | aviso | No salió el email de aviso «cambiaste tu contraseña» |
| `email_cashback_aprobado_fallo` | api | aviso | Aprobaste un cashback pero no salió el correo «Cashback aprobado» al socio (`cuenta`, `error`). La aprobación queda hecha y el panel lo dice. Si se repite, mira Resend (límite de 100 al día) |
| `logros_fallo` | api | error | No se pudieron leer o guardar los logros de un socio |
| `ciclo_fuente_fallo`, `noticias_fuente_fallo` | api | aviso | Una fuente del ciclo de mercado o de las noticias no respondió: sale con las demás |
| `perfil_telegram` | api | info | Un socio guardó (`accion: guardado`) o quitó (`quitado`) su usuario de Telegram (popup del alias o Mi perfil). Sin el usuario en el registro |
| `perfil_telegram_fallo` | api | error | La base de datos no guardó el Telegram de un socio (`cuenta`): mirar Supabase (¿existe la columna `telegram`?) |
| `calendario_fuente_fallo` | api | aviso | La lista rápida del calendario (Forex Factory) no respondió: se enseña la de antes (`con_lista_anterior`) o, si no hay, «no hemos podido cargar la lista». Si se repite mucho, mirar si cambió la dirección (`src/calendario.js`) |
| `web_error` «bonos: …» | web | aviso | La página de Bonos no pudo pintar las promociones (dato mal escrito en `BONOS` de `main.js`, o el navegador no sabe poner la fecha). El socio ve «No se pudieron cargar los bonos». Revisa la lista `BONOS` |
| `web_error` «calendario: Investing no carga tras 3 intentos» | web | aviso | El widget de Investing no cargó a un socio (3 intentos de 15 s): la web pasó sola a la lista rápida. Si sale a menudo, Investing está bloqueando: no hay que hacer nada más, la lista lo cubre |
| `velas_historial_fallo` | api | aviso | OKX no dio las velas antiguas de un gráfico: sale con las recientes (`inst`, `tf`) |
| `correos_fallo` | correos-job | error | La revisión de correos falló entera (`error`) |
| `correos_prueba`, `correos_prueba_fallo` | api | info / error | Botón «Correos de prueba» de la administración: cuántos salieron (`n`, `exchange`) o por qué no |
| `informe_dinero_fallo`, `informe_mercado_fallo`, `informe_volumen_fallo` | informe-job | aviso | El informe no pudo leer el dinero de los socios, el mercado o el volumen: sale sin esa parte |
| `informe_solicitudes_sin_leer`, `informe_uid_sin_comprobar` | informe-job, api | aviso | El informe no pudo leer las solicitudes de cashback, o comprobar los UID nuevos |
| `dinero_saldos_sin_leer`, `dinero_saldos_sin_guardar` | informe-job | aviso | No se pudieron leer o guardar los saldos del informe anterior (`v1/informe/saldos`): ese día no hay pérdidas ni liquidaciones |
| `ranking_sin_clave` | ranking-job | aviso | Llamada sin la clave interna |
| `vigilancia_fallo` | vigilancia-cron | error | La vigilancia de cada hora falló entera (`error`) |
| `frescura_cron`, `frescura_fallo` | frescura | aviso / error | Medición temporal (hasta el 28-12-2026): el cron no devolvió 202 o la medición falló |

## Vigilancia: si algo se cae

Hay dos vigilancias, para que una avise aunque la otra caiga:

1. **Netlify, cada hora** (`vigilancia-cron`). Comprueba:
   - que la web `xztraders.com` responde y es la nuestra;
   - `GET /api/salud` de la API: la API, las claves, Supabase y Resend;
   - que la tarea de correos de la tarde se ejecutó (desde las 19:30 de Madrid) y que el informe de la mañana salió (desde las 10:30);
   - errores de hoy: 1 email fallido o más, 20 errores de la API, 30 errores de la web.

   Si algo falla, manda un email a `REPORT_TO` («⚠️ xztraders.com: …»). Si sigue, lo recuerda cada 6 horas. Cuando se arregla, manda «✅ todo vuelve a funcionar». Si el correo es lo que falla, queda en el registro (`salud_aviso_fallo`) y se reintenta cada hora.
2. **GitHub Actions, cada 30 minutos** (`.github/workflows/vigilancia.yml`). Si `xztraders.com` o `/api/salud` no responden bien (3 intentos), abre una incidencia «⚠️ Caída» en el repositorio y GitHub te manda un email. Si sigue, comenta; cuando vuelve, la cierra. Sirve aunque Netlify o Resend estén caídos.

`GET https://xztraders-socios.netlify.app/api/salud` se puede abrir en el navegador: dice `ok` y el estado de cada servicio (`api`, `config`, `base_datos`, `correo`), sin ningún secreto. Responde 503 si algo falla (correo: con 3 o más emails fallidos hoy).

**Qué hacer según el aviso:**

| Aviso | Qué hacer |
| --- | --- |
| La web no responde | GitHub → Settings → Pages; githubstatus.com. Comprobar el dominio |
| La API no responde | Netlify → xztraders-socios → Deploys (¿falló el último?) y Logs; netlifystatus.com. Volver a publicar el último despliegue bueno |
| La base de datos no responde | Supabase → proyecto (¿pausado?, ¿caído?); status.supabase.com |
| Faltan claves | Netlify → Environment variables: `SESSION_SECRET`, `LBANK_API_KEY`, `LBANK_API_SECRET` |
| Fallan los emails / correo sin configurar | Resend → Logs y Domains; `RESEND_API_KEY` en Netlify; resend-status.com |
| La tarea de correos o el informe no se ejecutaron | Netlify → Functions → correos-cron / informe-cron y sus registros |
| Muchos errores de la API o de la web | Tabla `registros`: eventos `api_error`, `api_inesperado`, `web_error` |

## Errores de la web (navegador)

La web (`assets/js/main.js`, arriba del todo) manda a `POST /api/error` los errores de JavaScript que ven los socios: la página (sin parámetros), el mensaje y el archivo/línea. Nada del socio. Como mucho 5 por página, sin repetir, y no los de extensiones del navegador ni los fallos de red. Quedan como `web_error` y suman `errores:web`.

Además, los fallos que la web **captura** (un `catch`) van al mismo registro con `logWeb('dónde', err)` (en la administración, `logAdm`): `web_error` con `tipo` «capturado» y el mensaje empezando por el «dónde» (p. ej. «ranking: Unexpected token <»). No se mandan los fallos de red (sin conexión: la vigilancia mira si la API está caída) ni las respuestas de la API con código (`no_deposit`, `unavailable`…: esas ya las registra el servidor). Los `catch` que no registran dicen por qué con `// sin log: motivo` (p. ej. el almacenamiento del navegador en modo privado). `test/logs-y-pruebas.test.js` lo comprueba en todo el código.

## Seguridad y pruebas

- `npm test` (también en GitHub Actions en cada cambio, `.github/workflows/pruebas.yml`): servidor, emails, vigilancia y `test/seguridad.test.js`.
- `test/seguridad.test.js` comprueba: la administración da 401 sin su sesión (también con la de un socio o firmada con otro secreto); CORS solo desde la web; 405/404; cabeceras de seguridad (`nosniff`, `DENY`, `no-store`, HSTS) en todas las respuestas; los errores no devuelven detalles; ninguna clave, token ni email personal en el repositorio; todas las páginas con CSP sin `unsafe-inline`/`unsafe-eval` en los scripts; enlaces externos con `noopener`; el JavaScript sin `innerHTML`, `eval` ni `document.write`.
- La página de la API en Netlify lleva cabeceras de seguridad (`netlify.toml`).

## Contadores (tabla `estadisticas`)

Una fila por día de Madrid y clave. Solo números.

| Clave | Cuándo suma |
| --- | --- |
| `visitas:paginas`, `visitas:publicas`, `visitas:socios` | Cada página vista (de la web pública o del área de socios) |
| `visitas:entradas` | Página vista llegando desde fuera de la web (≈ visitas) |
| `embudo:<paso>` y `embudo:<paso>:lbank` / `:bingx` | Registro guiado `/empezar/`: personas que llegan a cada paso, en total y por exchange (una vez por visita; `POST /api/visita { f, x }`). Pasos en orden: `bienvenida`, `exchange`, `elige` (el primer exchange que elige, o el de `?ex=`), `enlace` (abrió el enlace del exchange) o `ya-tengo` (siguió sin abrirlo), `uid` (formulario), `datos` (UID válido), `intento` (pulsó «Entrar gratis»), `enviado` (cuenta creada) y `confirmado` (confirmó el email: lo cuenta el servidor en `/api/verificar`, también las altas de `/acceso/`). `vuelve`: abrió otra vez `/empezar/` a medias y siguió donde lo dejó. Los navegadores automáticos y los bots no cuentan |
| `embudo:error:<código>` | Por qué no pudieron crear la cuenta: `email_invalid`, `password_short`, `password_long`, `invalid_uid`, `email_taken`, `uid_taken`, `rate_limited`, `too_many_uids`, `bingx_pending`, `unavailable` u `otro`. Una vez por código y visita |
| `pagina:/ruta/` | Vistas de cada página |
| `registros`, `verificaciones`, `entradas:cuenta` | Registro, email confirmado, entrada con email y contraseña |
| `emails:verificacion`, `emails:reset` | Emails de confirmar email y de cambiar la contraseña |
| `emails:auto`, `emails:auto:<fase>-<n>` | Emails automáticos (total y cada uno) |
| `bajas`, `altas` | Bajas de los emails automáticos y vueltas a apuntarse |
| `correos:pasadas`, `correos:revisadas`, `correos:errores`, `correos:pendientes` | Resumen de cada pasada de la revisión |
| `fase:<antes>><después>` | Cambios de fase vistos en la revisión |
| `errores:api`, `errores:api:<ruta>`, `errores:inesperado`, `errores:resend` | Errores |
| `emails:fallo` | Email de la web (o de la vigilancia/informe) que Resend no envió |
| `errores:web` | Error de JavaScript en el navegador (`POST /api/error`) |
| `informe:enviado` | El informe de la mañana salió (lo mira la vigilancia) |
| `vigilancia:pasadas`, `vigilancia:caidas` | Pasadas de la vigilancia de cada hora y cuántas vieron algo caído |

Las visitas se cuentan desde la web con `navigator.sendBeacon` a `POST /api/visita`: sin cookies ni nada guardado en el navegador. Los bots, las páginas preparadas por detrás que no se llegan a abrir y los navegadores automatizados no cuentan. Para ver un día a mano en Supabase:

```sql
select clave, valor from public.estadisticas where dia = '2026-12-24' order by valor desc;
```

## Revisión diaria de fallos (Claude)

Además del informe, una tarea programada de Claude se ejecuta cada mañana después del informe. Revisa `/api/salud`, la tabla `registros` (errores, avisos, emails fallidos, errores de la web y la vigilancia de las últimas 24 h), los registros de Netlify, los contadores de Supabase y si hay incidencias «Caída» abiertas en GitHub. Si encuentra un fallo, lo investiga y avisa. No cambia nada en producción sin preguntar.

## Variables de entorno (Netlify)

Lista completa en el README («Variables de entorno»). Las de estas tareas:

- `REPORT_TO`: email del informe diario.
- `CORREOS_OFF=1`: apaga los emails automáticos (la revisión no se ejecuta).
- `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `RESEND_API_KEY`, `SESSION_SECRET`: sin ellas no funcionan ni la revisión ni el informe.

### Solicitudes de cashback

El cashback no se activa solo: el socio de LBANK pulsa **Solicitar cashback** en `/socios/cashback/` y queda **Pendiente** (`POST /api/cashback`, `src/solicitudes.js`). Se guarda en `socios` (`cb_estado`, `cb_solicitado_at`, `cb_revisado_at`, `cb_desde`, `cb_datos`).

1. Llega en el Excel del informe de la mañana (y se ve en `/socios/admin/#cashback`).
2. Darlo de alta en el panel de afiliado de LBANK (10 puntos de tu 80 %).
3. En `/socios/admin/` → Solicitudes de cashback → **Aprobar** (o Rechazar; «Volver a pendiente» lo deshace).

Aprobado, el socio ve sus cifras desde el **día de LBANK siguiente** a la aprobación (empieza a las 17:00 de España; 18:00 en verano), para no enseñar cashback de horas que LBANK aún no pagaba. Rechazado, puede volver a pedirlo. Depósito y volumen de `cb_datos` son los de su última visita a Cashback (como mucho cada 30 min). La cuenta master se ve como aprobada y no sale en la lista ni en el Excel.

## Tareas a mano

- **Dar de baja a alguien de los emails:** que use el enlace del email, o en Supabase: `update public.socios set mail_optout = true where email = '…';`
- **Borrar la cuenta de un socio (lo pide por Soporte):** `delete from public.socios where email = '…';`
- **Cuenta master:** `update public.socios set master = true where email = '…';` (todo desbloqueado, sin enlaces privados, sin emails automáticos).
- **Apagar los emails automáticos:** variable `CORREOS_OFF=1` en Netlify y volver a publicar el servidor.
- **Volver a mandar la serie de una fase a alguien:** `update public.socios set mail_stage = null, mail_step = 0 where email = '…';` (al día siguiente empieza otra vez desde el día 0).

## Publicar

1. Pruebas: `npm test` (todas tienen que pasar).
2. Web: subir a la rama `main` de GitHub. GitHub Pages la publica en 1 o 2 minutos.
3. Servidor: desplegar en Netlify (proyecto `xztraders-socios`) desde la carpeta del repositorio. El despliegue vuelve a pasar `npm test`.
4. Cambios de la base de datos: aplicar el SQL nuevo de `supabase/socios.sql` en Supabase antes de publicar el servidor que lo usa.

## Medición temporal: cada cuánto actualizan LBANK y BingX (hasta el 28-12-2026)

Las APIs de afiliados no documentan cada cuánto actualizan el volumen, el depósito y el saldo, ni cuánto tarda una operación en verse, así que se mide. `netlify/functions/frescura-cron.mjs` lanza cada 2 minutos `frescura-job.mjs`, que guarda lo que ve en la tabla `public.frescura` de Supabase (`supabase/frescura.sql`), una fila por socio y pasada:

- **LBANK** (las cuentas de socio verificadas, como mucho 7): `saldo`, `info` (las señales de `user/info`), `vol` y `com` (volumen de futuros y comisión de anteayer, ayer y hoy, días en UTC+8), `tInfo` y `tVol` (hora exacta de cada consulta). Cada 12 minutos, también `totalDep`, `dep7`, `dep7Suma`, `dep7Ultimo` (hora del último depósito de los últimos 7 días). En cada pasada, además, `hoyVol`/`hoyCom` (future/tradeTotalNew: volumen de futuros de hoy, que según el documento de LBANK suma las horas ya cerradas) y `ops`, `opsVol`, `opsUltima`, `opsInsertada` (future/tradePageNew: operaciones sueltas de hoy con su hora). El documento de LBANK (Affiliate API V2.9) dice que trade/user solo trae hasta ayer (T-1), nunca el día en curso. Además, una fila `u='equipo'` con el dueño de la clave y todos sus invitados (userType ALL): `hoyVol`, `ops` y `ultimas` (las 30 últimas operaciones de hoy como [hora de la operación, hora en que LBANK la guardó, importe], sin identificadores). Sirve para medir cuánto tarda una operación en salir en la API. En BingX, además de `u='todos'` (commissionDataList v1, la que usa el panel), `u='todos-v2'` con la v2 de la documentación actual (businessType perpetualFutures), para comparar cuál se actualiza antes. La documentación de BingX (developers.bingx.com) no dice cada cuánto se actualizan; sí da límites: commissionDataList y depositDetailList, 20 por segundo por cuenta y 2 cada 10 s por IP; inviteRelationCheck, 20 por segundo.
- **BingX** (si tiene claves): `u = 'todos'` con el volumen por día de todos los invitados, y los 5 que más operan con `vol`, `saldo`, `info` y, cada 12 minutos, los depósitos.
- `exchange = 'meta'`: un resumen de cada pasada (y sus errores).

**Conclusiones (26-12-2026, 3 días de datos, sin errores):**

| Dato | Exchange | Cada cuánto |
| --- | --- | --- |
| Operación suelta (`future/tradePageNew`) | LBANK | 1–2 min (máx. ~5) |
| Resumen de hoy (`future/tradeTotalNew`) | LBANK | Cada hora, hacia el minuto :34; suma justo hasta la hora en punto |
| Día cerrado (`trade/user`) | LBANK | ~45 min tras la medianoche de China (un solo día medido) |
| Saldo (`user/info`) | LBANK | Cada hora, hacia el minuto :14 |
| Depósito | LBANK | ≤ 6 min (un solo depósito) |
| Volumen de hoy (v1 y v2, iguales) | BingX | Cada pocos minutos |
| Depósito | BingX | Sin datos |

Los socios van anónimos (`u`, huella del UID con `SESSION_SECRET`). Solo lee. Se para sola el 28-12-2026 (`FRESCURA_HASTA` en `src/frescura.js`). Después: borrar `src/frescura.js`, `test/frescura.test.js`, los dos `netlify/functions/frescura-*.mjs` y la tabla (`drop table public.frescura;`).

- **Registro guiado** (`/empezar/`, `initSignup` en main.js): todos los «Entrar gratis» de la portada llevan aquí. Pasos: lo que consigue → exchange (abre el enlace de XZ TRADERS en otra pestaña) → UID → email y contraseña (`POST /api/registro`) → «Revisa tu email». Guarda en el navegador (`xz_alta`, 7 días) el paso, el exchange, el UID y el email, nunca la contraseña. **Al volver a entrar por el enlace (visita nueva) siempre pasa por el paso del exchange, sin ninguno elegido** (salvo `?ex=`); de lo guardado solo se rellenan el UID y el email. Solo una recarga o atrás/adelante en la misma pestaña sigue donde estaba. `?ex=lbank|bingx` elige el exchange.
- **Consultar UID** (administración, `GET /api/admin/uid?uid=&desde=AAAA-MM-DD` con la clave de admin, `src/consulta.js`): para cualquier invitado de LBANK, aunque no esté en la web. Futuros día a día desde la fecha (90 días como mucho): volumen y comisión (`/trade/user`), lo pagado de verdad (`payFee` de `/future/tradeTotalNew`), la diferencia, el 10 % de la comisión y sus depósitos (`/money/detail/list`, `IN_DEPOSIT`). No guarda nada. Los reembolsos que LBANK le da al socio no se ven por la API: `/money/detail/list` solo acepta `IN_DEPOSIT` (con otros tipos, «The parameter is invalid»).
