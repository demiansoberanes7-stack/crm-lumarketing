# Runbook de rendimiento: release, carga y rollback

## Precondiciones

- No ejecutar pruebas de carga ni `EXPLAIN ANALYZE` contra producción.
- Staging debe tener `DATABASE_URL` aislada y `MEDIA_DIR` propio, con datos
  sintéticos o copia reciente. El worktree local no tiene `.env`, `psql` ni
  Docker; por eso M2b sigue abierto.
- Redis solo se activa cuando exista un endpoint Node-compatible confirmado y
  aprobado en hPanel. No habilitar cache global de Hostinger sobre rutas
  autenticadas.
- La CDN de `crm.lumarketing.digital` ya está activa. El cache global del
  servidor está deliberadamente apagado.

## Checklist previo

1. `pnpm db:guard`
2. `pnpm typecheck`
3. `pnpm lint`
4. `pnpm test`
5. `NODE_OPTIONS=--max-old-space-size=6144 pnpm build`
6. `git diff --check`
7. `PERF_ALLOW_REMOTE=1 PERF_BASE_URL=https://crm.lumarketing.digital PERF_SAMPLES=5 pnpm perf:baseline`
8. Confirmar que las rutas `/api/health`, `/api/admin/performance` y
   `/api/copilot/chat/stream` existen en el build.
9. Verificar en hPanel: CDN activa, SSL activo, cacheless mode desactivado.
10. Si hay cambio de media: ejecutar primero el dry-run del backfill:
    `MEDIA_DIR=<staging-media> pnpm media:webp:backfill -- --limit=100`.

## Smoke posterior al despliegue

- `GET /api/health` → 200, `ok: true`.
- Panel `/settings/performance` visible solo para el operador de instancia;
  un owner normal recibe 404 en la página y 403 en la API.
- `/api/admin/performance?minutes=1` → 200 con `cache-control: no-store`; no
  contiene IDs crudos de usuario/tenant.
- Clientes: búsqueda con debounce, paginación con “Cargar más” y skeletons, sin
  solicitudes duplicadas al teclear rápido.
- Copiloto: `POST /api/copilot/chat/stream` devuelve `text/event-stream`, el
  texto aparece progresivamente y se persiste solo una vez; fallback JSON sigue
  funcionando si el streaming no está disponible.
- Media pública con `Accept: image/webp`: si existe sidecar devuelve
  `Content-Type: image/webp` y `Vary: Accept`; sin sidecar devuelve original.
- `curl -I` sobre `/advisor-web-template/assets/*`, `script.js`,
  `properties.js`, `styles.css` y `properties.css`: verificar
  `Cache-Control` breve; el HTML debe seguir revalidable (`max-age=0`).
- Verificar Brotli/Gzip con `Accept-Encoding: br, gzip`; no añadir otra capa
  de compresión.

## Carga y estrés (solo staging)

- Repetir `perf:baseline` con el `PERF_BASE_URL` de staging y registrar p50/p95.
- Aumentar `PERF_SAMPLES` de forma gradual, sin convertirlo en un ataque: el
  script es secuencial por ruta y no guarda cuerpos ni credenciales.
- Observar `/api/admin/performance`: p95 por ruta, 5xx, memoria, event-loop y
  uptime. Para pool PostgreSQL y colas hace falta instrumentación adicional en
  el hosting.
- Soak breve: repetir la medición y revisar que memoria/handles no crezcan sin
  límite. No dejar workersconversiones masivas corriendo sin control.

## Rollback

1. Si cruza un umbral, detener la promoción y desplegar el commit anterior;
   Hostinger publica automáticamente desde `main`.
2. Si el problema es streaming: el cliente ya hace fallback a
   `/api/copilot/chat`; se puede deshabilitar la ruta nueva sin tocar la
   persistencia del Copiloto.
3. Si el problema es WebP: dejar de servir sidecars (quitar la negociación por
   `Accept` en `media-path.ts` y rutas privadas). Los originales nunca se
   reemplazaron; el backfill se puede detener con `Ctrl+C` y reanudar con
   `--after=<nextAfter>`.
4. Si el problema es paginación: los llamadores sin `limit`/`cursor` conservan
   el contrato anterior (`contacts` sin `nextCursor`).
5. Si el problema es caché de navegador: limpiar CDN con
   `hosting_cache_clear` scope `cdn` y revisar los headers de la versión
   anterior.
6. Si el problema es autorización del panel: denegar `/api/admin/performance`
   y `/settings/performance` hasta corregir; no exponer métricas entre tenants.
7. Migraciones: no revertir SQL destructivo a mano. El esquema de esta entrega
   no añadió columnas ni índices; solo código y dependencias.
