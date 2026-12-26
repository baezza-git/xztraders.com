# Documentación de xztraders.com

Empieza por `CLAUDE.md`, en la raíz: las reglas del dueño y la forma de trabajar, en una página.

| Documento | Para qué |
| --- | --- |
| [`../CLAUDE.md`](../CLAUDE.md) | Reglas, mapa rápido, cómo trabajar y trampas. **Léelo siempre** |
| [`ARQUITECTURA.md`](ARQUITECTURA.md) | Piezas, páginas, rutas de la API, módulos de `src/`, tablas y almacenes |
| [`NEGOCIO.md`](NEGOCIO.md) | Qué ofrece XZ TRADERS, el cashback, los exchanges, el tono y lo que no se puede volver a poner |
| [`PUBLICAR.md`](PUBLICAR.md) | Cómo publicar la web, la API y la base de datos, comprobarlo y volver atrás |
| [`PRUEBAS.md`](PRUEBAS.md) | `npm test`, la API local y Playwright, con sus trampas |
| [`OPERACIONES.md`](OPERACIONES.md) | Tareas de cada día, informe, registros (eventos), contadores, vigilancia y qué hacer si algo falla |
| [`HISTORIAL.md`](HISTORIAL.md) | Pendientes con fecha, tareas programadas y cambios publicados |
| [`../README.md`](../README.md) | Detalle del producto: niveles, ventajas, variables de entorno, seguridad, perfil, app web, emails por fase |

## Cómo mantenerla

- Con cada cambio publicado, añade una línea arriba en `HISTORIAL.md` y actualiza el documento del tema.
- Si el dueño pide algo nuevo que es una regla («no quiero…», «siempre…»), apúntalo en `CLAUDE.md` (sección 1) y en `NEGOCIO.md`.
- Al terminar un pendiente, quítalo de `HISTORIAL.md` y de `CLAUDE.md` (sección 6).
