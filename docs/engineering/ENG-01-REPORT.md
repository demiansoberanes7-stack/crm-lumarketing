# ENG-01 — Informe de línea base y observabilidad

**Estado:** fase completada. Los dos criterios que quedaron parciales (separación de espera de pool frente a round-trip por query, y planes con cardinalidad representativa) se cerraron con Postgres.js 4.3 y un workbench sintético. No se inició ENG-02.

## Identidad base

- Repositorio: checkout local de `crm-lumarketing`.
- Rama: `feat/crm-roadmap`.
- SHA base: `8b509fbe324ac9820f16a948fdf69157160ef06a` (`test: alinear validaciones del dashboard`).
- Los cambios ENG-01 se entregan como un commit propio antes de iniciar el dashboard.

## Decisiones y tradeoffs

- Histogramas por grupos de ruta con límites fijos y máximo de series; nunca IDs, URLs crudas, parámetros ni contenido.
- Postgres.js 3.4.9 → 4.3.0 para usar los canales públicos de tracing (`postgres:query`, `postgres:pool`). `infer: true` conserva la inferencia de parámetros de v3. Se mantiene el pool máximo de 5.
- Separación observada: `queued→sent` = espera de cola del driver; `sent→complete` = round-trip de query; `sent→firstByte` = primer byte; `firstByte→complete` = transferencia/parseo. No se etiqueta SQL ni parámetros. `sent→complete` **no** es CPU SQL del backend; eso se declaró como límite, no se inventó.
- Snapshot DB: conexión reservada + `SELECT 1`, `client.stats`, actividad/locks y `pg_stat_database.deadlocks`.
- Workers: arranque, ciclo, último éxito/error, in-flight y tiempos de job; `starting` no se presenta como salud.
- Sin servicios externos nuevos; sin migraciones.

## Evidencia de código (archivo:línea)

- `src/lib/db/index.ts:14-30`: pool 5 + `infer: true` + `DATABASE_POOL_MAX`.
- `src/server/observability/metrics.ts:3-5,70-133,135-180`: histogramas, tracing DB, labels allowlist.
- `src/server/observability/metrics.ts:248-365,366-430`: jobs y health de workers, snapshot.
- `src/server/observability/runtime.ts:28-73,75-123,173-204`: DB/pool/deadlocks, colas, cobertura declarada.
- `src/lib/api.ts:36-74,97-102`: HTTP central y owner-only.
- `src/app/api/settings/diagnostics/runtime/route.ts:1-11`: diagnóstico agregado, sin cache.
- `src/app/api/health/live/route.ts:1-9`: liveness sin DB.
- `src/instrumentation.ts:6-85`: arranque de workers y fallos registrados.
- `scripts/eng01-load.mjs`: runner sintético, deltas de métricas DB, solo loopback.
- `tests/unit/observability-metrics.test.ts`, `tests/unit/health-live.test.ts`: pruebas nuevas.

## Pruebas y métricas

| Verificación | Resultado |
|---|---|
| `db:guard` | Pass; sin migraciones nuevas |
| TypeScript | Pass (heap 4 GiB) |
| ESLint | Pass; 3 warnings preexistentes de `<img>` |
| Vitest | 2,538 passed / 2 skipped (más prueba nueva de tracing: 7 en el archivo de métricas) |
| Build Next.js | Pass |
| Runner ligero | 120/120; 108.51 req/s |
| Runner representativo | 120/120; 18.84 req/s con 2k contactos/leads, 1k conversaciones, 1k productos |
| EXPLAIN ANALYZE BUFFERS | Workbench efímero con `ANALYZE`; ver `RELIABILITY_BASELINE.md` |

Con volumen representativo, p95 cliente: conversaciones 694.40 ms, pipeline 245.60 ms, contactos 71.84 ms, catálogo 78.72 ms. Espera cola→envío media 0.038 ms; round-trip SELECT medio 19.532 ms.

## Aceptación ENG-01

| Criterio | Estado |
|---|---|
| Mapa de rutas y límites transaccionales | Cumplido (`LATENCY_MAP.md`) |
| HTTP, colas, jobs, externos y errores agregados | Cumplido para wrappers centrales y handlers seleccionados |
| Espera de pool y round-trip por query | Cumplido con tracing oficial del driver; límite de CPU SQL documentado |
| CPU, RSS, heap, event loop, swap, disco, conexiones, locks | Cumplido en snapshots locales |
| Deadlocks, edad de colas, retries/fallos | Cumplido (acumulado y snapshots del proceso) |
| Liveness / readiness / salud de workers | Cumplido; diagnóstico owner-only |
| Escenario repetible P50/P95/P99/throughput | Cumplido en dos niveles de datos |
| EXPLAIN y tres focos con evidencia | Cumplido con fixture poblado |
| Sin cambio de reglas de negocio | Cumplido |

## Riesgos residuales

- Métricas por proceso; no sobreviven reinicio ni agregan réplicas.
- `sent→complete` incluye red y transferencia, no CPU PostgreSQL pura.
- Muestras locales cortas; ninguna acredita SLO de producción.
- Proveedores externos y SSE concurrente no cargados.

## Rollback

Revertir el commit de ENG-01 (observabilidad, métricas de runtime, rutas de liveness/diagnóstico, instrumentación de workers, runner y `docs/engineering/*`). No hay migraciones. El DB efímero y su contenedor se eliminaron; los volúmenes preexistentes quedaron intactos.

## Límite de fase

ENG-01 queda cerrado. ENG-02–ENG-08 del plan maestro siguen sin autorización; el trabajo posterior del usuario es un proyecto de dashboard aparte.
