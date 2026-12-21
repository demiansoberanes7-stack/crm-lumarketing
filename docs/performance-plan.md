# Rendimiento, operación y seguimiento

## Arquitectura auditada

Next.js 15/React 19, PostgreSQL/Drizzle, medios bajo `MEDIA_DIR` (por defecto
`/data/media`). Hostinger Web Business: CDN encendida, SSL activo; cache global
del servidor apagado. El paquete no tenía Redis. El runtime inicia múltiples
pollers PostgreSQL en el proceso Next; Temporal existe en el repo pero no se
inicia desde instrumentation. Se conserva esta topología hasta confirmar workers
externos compatibles con el hosting.

`src/server/diagnostics/context.ts` ya propaga correlation IDs y
`diagnostics/logger.ts` guarda errores sanitizados. No se añadirá una fila SQL por
cada request para medir latencia. El pool postgres-js usa `max: 5`, `idle_timeout:
20` y `connect_timeout: 10` por el pooler Supabase; no se aumenta sin presupuesto
global de conexiones.

## M0 — Baseline

`scripts/perf-baseline.mjs` ejecuta GET secuenciales de bajo volumen. Por defecto
apunta a `127.0.0.1:3101`, guarda solo status/bytes/tiempos/headers seleccionados
y bloquea destinos remotos sin autorización explícita.

```sh
PERF_BASE_URL=http://127.0.0.1:3101 corepack pnpm perf:baseline
PERF_ALLOW_REMOTE=1 PERF_BASE_URL=https://crm.lumarketing.digital PERF_SAMPLES=5 corepack pnpm perf:baseline
```

Primera muestra pública (2026-12-21; 1 calentamiento + 5 muestras, un cliente):

| Ruta | Status | p50 total | p95 total | Bytes | Headers |
|---|---:|---:|---:|---:|---|
| `/api/health` | 200 | 80.43 ms | 86.92 ms | 145 | `br`; consulta DB incluida |
| `/advisor-web-template/index.html` | 200 | 26.44 ms | 31.24 ms | 11,745 | gzip, `max-age=0` |
| `/advisor-web-template/properties.html` | 200 | 26.77 ms | 28.79 ms | 1,975 | gzip, `max-age=0` |
| `/advisor-web-template/assets/logo.png` | 200 | 25.93 ms | 77.75 ms | 7,354 | `max-age=0`, sin compresión (PNG) |

No llegaron `Age`/`X-Cache`/`CF-Cache-Status`: esta muestra no prueba un CDN hit.
Brotli/Gzip ya se observan. Se conserva HTML revalidable y se añadieron headers
de caché breves solo para assets, CSS y JS estáticos de la plantilla:
`max-age=300, s-maxage=600, stale-while-revalidate=60`. Pendiente verificarlo
después de un despliegue.

## M1 — Interfaz, búsqueda y paginación

- Command palette ya tenía debounce de 180 ms y AbortController; ahora limpia
  resultados viejos mientras consulta el nuevo texto.
- Contact autocomplete exige dos caracteres, espera 250 ms, cancela solicitudes
  previas y pide 20 filas. Clientes dejó de aplicar doble debounce: `ModuleSearch`
  controla la espera de 250 ms y `ContactsClient` cancela requests obsoletos.
- Clientes usa cursor keyset estable (`updated_at DESC, id DESC`), páginas de 50,
  “Cargar más” y skeletons. `/api/contacts` conserva el contrato legado sin
  parámetros y devuelve `nextCursor` solo al recibir `limit` o `cursor`.
- La búsqueda global sigue limitada a 5 resultados por cada una de 10 categorías,
  con queries paralelas y cancelación; no se convierte en una lista ilimitada.

## M2 — Consultas/N+1

- Las consultas de etapa/contacto ahora usan `EXISTS` para filtrar y solo cargan
  etapa/prioridad/monto de los IDs de la página.
- Copiloto reemplaza hasta 8 consultas de último mensaje por un `DISTINCT ON`.
- Instructivos reemplaza dos lecturas por producto por un LEFT JOIN por lote para
  comparar hashes de receta.
- No se añadieron índices por falta de DB aislada. No hay `.env`, `psql` ni Docker
  en este entorno; `EXPLAIN ANALYZE` debe ejecutarse en staging, no producción.

## M3 — WebP/CDN/cache

- `sharp` genera sidecars `*.optimized.webp` para nuevas fotos de catálogo,
  variantes de ficha, logos, fotos de asesores, notas con imágenes y media
  persistida por WhatsApp/chat. El WebP se limita a 2,560 px y 16 MP; se conserva
  el original para PDFs, descargas y proveedores. SVG se rasteriza para navegador,
  pero el original sigue disponible.
- `/api/media/public` negocia `Accept: image/webp` y `Vary: Accept`. Las rutas
  privadas sirven WebP solo cuando el cliente lo acepta; si no hay sidecar, usan
  el original. La conversión no reemplaza originales.
- Para backfill de medios existentes:
  - `pnpm media:webp:backfill -- --limit=100` es dry-run.
  - `pnpm media:webp:backfill -- --apply --limit=100` escribe sidecars.
  - Reanudar con `--after=<nextAfter>` del JSON anterior.
- La CDN está activa. Cache global de Hostinger sigue apagado deliberadamente
  para evitar riesgo con rutas autenticadas; solo se cachean recursos públicos.
- Redis sigue pendiente de endpoint/costo compatible con Node. No se añadió una
  dependencia ni se habilitó un cache Redis inexistente.
- Falta ejecutar backfill en el volumen de producción, verificar cache hit y
  desplegar los nuevos headers/código.

## M4 — Streaming, timeouts y dependencias

- `/api/copilot/chat/stream` emite SSE (`meta`, `delta`, `error`, `done`) con
  `chatTextStream` contra el proveedor compatible con OpenAI (`stream: true`).
  El cliente actualiza la burbuja del asistente con cada delta; el mensaje se
  persiste una sola vez al terminar. El endpoint JSON anterior permanece como
  fallback. Un reintento de streaming duplicaría tokens, por lo que no se
  reintenta automáticamente.
- Se añadieron timeouts explícitos a llamadas externas que no los tenían:
  Meta Insights (20 s), descarga y subida de media de Meta/WhatsApp (30–60 s),
  Instagram (30 s), Google OAuth/Calendar y Zoom (20 s) y el streaming de IA
  (60 s). Se respetan los timeouts y señales ya existentes en GA4, Google
  Business, YouTube, Apify, SERPer, WAHA, Mercado Libre y webhooks salientes.
- Auditoría de imports: `date-fns` no tenía uso y se eliminó. `@temporalio/activity`
  se conserva porque es peer de `@temporalio/workflow`/`client`; el worker no se
  activa sin confirmar soporte del hosting.

## M5 — Panel privado, primer corte

- `withAuth` mantiene un ring buffer de 5,000 muestras en memoria, sin writes a
  PostgreSQL. Cada muestra guarda ruta normalizada, status, duración y huellas
  SHA-256 truncadas de usuario/tenant; no guarda contenido ni IDs crudos.
- `/api/admin/performance` y `/settings/performance` vuelven a comprobar
  `role=owner` más `isInstanceOwner` en servidor. El enlace solo aparece en
  settings del operador. El endpoint es `no-store`.
- Panel incluye p50/p95 y 5xx por ruta, usuario e instancia, 20 requests lentas,
  RSS/heap/event-loop/uptime del proceso, actualización cada 15 s y un enlace al
  control existente de negocios SaaS.
- La muestra cubre solo este proceso Node. CPU/RAM física, pool PostgreSQL, depth
  de colas y otras réplicas requieren instrumentación/soporte adicional de
  Hostinger; no se presentan como medidos.

## Gates y rollback

1. M0 baseline + decisiones de plataforma.
2. M1 UX/API paginada.
3. M2 `EXPLAIN`, índices y pool contra staging.
4. M3 WebP/CDN/Redis con aislamiento de tenant.
5. M4 trabajos lentos/streaming; M5 panel privado; M6 carga y release.

Umbrales provisionales: rollback si p95 sube >20% contra baseline durante 10 min,
5xx >1% por 5 min, pool/memoria >90% de cuota, costo forecast >25% del presupuesto
sin aprobación, o cualquier fuga entre organizaciones. Avisar a +15% de costo.

## Hostinger y decisiones pendientes

La CDN de `crm.lumarketing.digital` está activada; cache del servidor está
desactivado. No se activa globalmente hasta probar políticas específicas de rutas
autenticadas. No hay endpoint Redis confirmado. Para indexar, hace falta un
`DATABASE_URL` de staging configurado localmente; nunca usar producción para
`EXPLAIN ANALYZE` o pruebas de carga.

## Validación local

En esta rama local, aún sin commit/push/deploy:

- `db:guard`, typecheck y lint: pasan.
- Suite: 289 archivos, 2,447 tests pasan (incluye streaming SSE, panel de
  rendimiento y conversión/backfill WebP).
- Build con Sharp y el trazado de sus binarios nativos: OK.
- Hay advertencias Vite preexistentes por imports dinámicos en
  `tests/unit/version.test.ts`; no fallan tests.
