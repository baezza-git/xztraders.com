# Publicar

**Regla:** solo se publica cuando el dueño dice «Publicar», «Sí» o «Publica» para ese cambio. Antes, el cambio tiene que estar subido a la rama de trabajo con `npm test` en verde.

## Lista rápida

1. ¿Cambió `main.js` o `styles.css`? Entonces `npm run build` y versión nueva (`?v=`) en todos los HTML (ver abajo).
2. `npm test` en verde.
3. Commit y push a `claude/registro`.
4. **Web:** publicar en `main` (paso A).
5. **¿Cambió `src/`, `netlify/` o `netlify.toml`?** Publicar en Netlify (paso B).
6. **¿Cambió `supabase/socios.sql`?** Aplicar lo nuevo en Supabase (paso C), **antes** que el paso B si el código lo necesita.
7. Comprobar en producción (paso D).
8. Decirle al dueño, corto, que está publicado y comprobado.

## Versión de JS y CSS (cache-buster)

Los HTML cargan `main.min.js?v=…`, `styles.min.css?v=…` y `admin.js?v=…`. Si cambian, sube la versión para que nadie se quede con la vieja:

```bash
grep -o 'main.min.js?v=[0-9a-z]*' index.html          # versión actual, p. ej. v=20261226c
sed -i 's/v=20261226c/v=20261226d/g' $(grep -rl "v=20261226c" --include=*.html . | grep -v node_modules)
```

El formato es `AAAAMMDD` + una letra que sube con cada versión del día.

## A. Web (GitHub Pages)

```bash
git fetch -q origin main && git merge-base --is-ancestor origin/main HEAD && git push -q origin claude/registro:main
```

- `merge-base` comprueba que `main` no tiene commits que la rama no tenga. Si falla, haz `git merge origin/main`, pasa las pruebas y repite.
- GitHub Pages tarda 1 o 2 minutos. Espera hasta que salga el cambio:

```bash
for i in $(seq 1 15); do curl -s https://xztraders.com/socios/ | grep -q "TEXTO_NUEVO" && { echo ok; break; }; sleep 20; done
```

## B. API (Netlify)

Netlify **no** está conectado a git, así que hay que publicarlo a mano:

1. Herramienta `mcp__Netlify__netlify-deploy-services-updater` (si no está cargada, cárgala con ToolSearch) con:
   `{"operation":"deploy-site","params":{"siteId":"ffc83059-2266-42d5-8b1a-cd6c945e168e"},"aiAgentName":"claude-code"}`
2. Ejecuta el comando que devuelve, desde la raíz del repo:
   `timeout 590 npx -y @netlify/mcp@latest --site-id … --proxy-path "…" 2>&1 | tail -1`
3. Tiene que acabar en `Deploy is ready!`. El build de Netlify ejecuta `npm test`: si falla una prueba, no se publica.

## C. Base de datos (Supabase)

- Proyecto `ivzcjmunmokzqvjgbwbi`. Añade el cambio a `supabase/socios.sql`, siempre idempotente (`if not exists`).
- Aplica **solo lo nuevo** con `mcp__Supabase__apply_migration` (con un nombre en snake_case).
- Toda tabla nueva lleva RLS, `revoke all … from anon, authenticated` y `grant …` solo a `service_role`.
- Nunca borres datos sin preguntar.

## D. Comprobar en producción

```bash
A=https://xztraders-socios.netlify.app
curl -s $A/api/salud                                          # {"ok":true,...} y 200
curl -s -o /dev/null -w '%{http_code}\n' $A/api/admin/revenue  # 401 (sin token)
curl -s "https://xztraders.com/assets/js/main.min.js?v=VERSION" | grep -c "algo nuevo"
```

Si añadiste datos de prueba en producción (un `web_error`, un contador…), **bórralos** para que no salgan en el informe.

## Volver atrás

- **Web:** `git revert <commit>` en la rama de trabajo, pruebas y publicar con el paso A. No hagas force-push a `main`.
- **API:** en Netlify → Deploys, publicar el despliegue anterior. O revertir y repetir el paso B.
- **Base de datos:** los cambios son aditivos. Para deshacer una columna o tabla, pregunta antes al dueño.
