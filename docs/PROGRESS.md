# Progreso — arquitectura objetivo

> **Estado general (actualizado 2026-12-15):** documentación completada; bases de la arquitectura **parcialmente implementadas** (contexto, permisos, vault, auditoría, shared kernel y primera rebanada de contactos). El monolito sigue siendo la unidad desplegable.
> **Snapshot:** auditoría original sobre `f6a87c9`; el árbol de trabajo actual tiene cambios sin commitear y specs retroactivas `025`–`028`.
> Este archivo es el estado durable del roadmap. Los specs escritos después de implementar se marcan como **a posteriori** y no se cuentan como diseño previo (`specs/README.md`). Ninguna iniciativa se marca **Hecha** sin gates, self-test y verificación en vivo.

## Línea base verificada

| Elemento | Estado | Evidencia |
|---|---|---|
| Auditoría de estado actual | Completada | `docs/architecture/CURRENT_STATE.md` |
| Mapa de dependencias y ciclos | Completado | `docs/architecture/MODULE_DEPENDENCIES.md` |
| Auditoría de esquema y datos | Completada | `docs/architecture/DATABASE_SCHEMA.md` |
| Arquitectura objetivo y reglas | Completada | `docs/architecture/TARGET_ARCHITECTURE.md` |
| Roadmap priorizado | Completado | `docs/ROADMAP.md` |
| Registro de decisiones | Completado (propuestas) | `docs/architecture/DECISIONS.md` |
| Deuda consolidada | Completada | `docs/TECHNICAL_DEBT.md` |
| Gates en `f6a87c9` | Verdes en la sesión de auditoría | CI `default` y `completo`: `db:guard`, typecheck, lint, test, build; build de imagen Docker |
| Despliegue en producción | No verificado en esta auditoría | Solo se inspeccionó el repositorio; ver `SPEC-023` en `docs/PENDIENTES.md` |

## Estado de las iniciativas

| Id | Iniciativa | Prioridad | Estado | Dependencias | Próximo paso |
|---|---|---|---|---|---|
| R-01 | Test de arquitectura | P0 | **En curso (parcial)** | — | `src/modules/shared` y `tests/unit/module-graph.test.ts` usan manifiestos sintéticos; falta escanear imports/escrituras reales |
| R-02 | Contratos y shared kernel | P0 | **En curso (parcial)** | R-01 | Kernel de contratos/grafo y módulo contacts iniciados; faltan `errors`/`events` y contratos por dominio |
| R-12 | Divergencia de estados del catálogo | P0 | **En verificación** (`specs/029`) | — | Migración `0135` y CHECK en `schema.ts` listos; falta probar en BD de prueba |
| R-03 | Ciclo `inbox/send ↔ ingest` | P0 | Pendiente | R-02 | Mover `serializeMessage` a shared kernel |
| R-04 | Ciclo automatizaciones | P1 | Pendiente | R-02 | Contrato de eventos para eventos de lead/actividad |
| R-05 | Eventos persistentes unificados | P1 | Pendiente | R-03, R-04 | Unificar idempotencia/lease/auditoría sin nueva cola externa |
| R-06 | SSE como proyección | P1 | Pendiente | R-05 | Definir catch-up desde log persistente |
| R-07 | Registro de integraciones | P1 | Pendiente | R-02 | Catálogo de capacidades tipadas por proveedor |
| R-08 | Firma y secretos centralizados | P1 | **Parcial** (`specs/026`) | R-07 | Vault y resúmenes listos; faltan registry, firma, allowlist y reintentos |
| R-09 | Registro de herramientas IA | P1 | Pendiente | R-02, R-07 | Definir esquema de `AgentTools` y scopes |
| R-10 | Auditoría de IA | P1 | **Parcial** (`specs/027`) | R-09 | Auditoría empresarial lista; falta unificarla con MCP/IA |
| R-11 | Aislamiento multiempresa en BD | P1 | Pendiente | R-02 | Decidir entre FK compuestas y RLS (D-06) |
| R-13 | Unique de `google_ads_metric` | P1 | Pendiente | — | Decisión de grano y migración aditiva |
| R-14 | Unicidades `member` y lead principal | P2 | Pendiente | — | Decisión de negocio (D-07) |
| R-15 | Métricas unificadas | P2 | Pendiente | R-02 | Una sola fuente para dashboard/comercial |
| R-16 | Correlación uniforme | P2 | Pendiente | R-05 | Propagar ID de diagnóstico a colas |
| R-17 | Lumark Connect multiinstancia | P2 | Pendiente | R-11 | Dos organizaciones y dos sitios aislados |
| R-18 | División de clientes UI | P3 | Pendiente | R-02 | SpeCs por pantalla, sin cambios funcionales |

Leyenda: **Pendiente** (sin spec) · **Especificada** (spec/plan/tasks listos) · **En curso** · **Parcial** (código verificado pero faltan criterios) · **En verificación** · **Hecha** (gate + E2E + verificación en vivo) · **Bloqueada** (decisión/credencial pendiente).

Specs abiertas en esta sesión: `025-monolito-modular-base` (R-01/R-02 cerrados; E2E y vivo bloqueados), `026-credenciales-vault` (R-07/R-08 cerrados; rotación bloqueada), `027-auditoria-empresarial` (R-09/R-10 cerrados; vivo bloqueado), `028-modulo-contacts` (dependsOn cerrado; rewireo bloqueado por otros dominios), `029-catalog-estado-borrador` (verificación operativa bloqueada), `030-lumark-connect-landing` (API para la landing, con tests propios), `031-leads-pipeline-module` y `032-conversations-module` (refactors modulares con rewireo a `public.ts` y gates verdes), `033-business-events-catalog` (catálogo v1 + outbox transaccional en contactos; resto de productores pendientes) y `034-automation-workflow-model` (Prompt 37: modelo versionado en verificación).

## Pendientes heredados que no son de arquitectura

De `docs/PENDIENTES.md`, y que no deben mezclarse con el roadmap:

- **SPEC-023** — publicación y comprobación autenticada en producción: requiere acceso operativo y credenciales del dueño.
- **Lumark Connect multiinstancia** — se rastrea como R-17, pero su verificación depende de entorno externo.
- **Analítica externa** — checklist de `docs/prompt-maestro-analitica.md`, no tareas del monolito.
- **D1–D4** — decisiones de producto ya resueltas por defecto en `docs/PENDIENTES.md`; se registran en `DECISIONS.md` para trazabilidad, no reabren trabajo.

## Cómo se registra un avance

Al cerrar una iniciativa:

1. Se crea `specs/NNN-nombre/` con spec, plan y tasks; el `tasks.md` es el estado durable.
2. Se marca **En curso** solo cuando existe ese directorio y hay una tarea ejecutándose.
3. Se marca **En verificación** cuando el código pasa gates y el self-test E2E con mocks; se adjunta evidencia observable (salida del gate/ID de corrida), no un 2xx aislado.
4. Se marca **Hecha** únicamente tras verificación en vivo y con la decisiones ADR correspondientes cerradas.
5. Si aparece un bloqueo real (decisión de producto, credenciales, acción irreversible), se marca **Bloqueada** con el motivo y se vuelve al dueño una sola vez con todas las preguntas agrupadas.

## Prompt 37 — Modelo de automatizaciones (intervenciones 1–3)

- **Preflight:** confirmado el estado real de `automation-flows`: el editor y motor existen, pero los flujos se guardan como JSON mutable en `integration.credentials`; no hay versiones ni publicación inmutable. `automation_execution` ya es una cola persistida con dedupe parcial y worker recuperable.
- **Dependencias aplicables:** tenant por `organizationId`, autenticación/roles, `scoped()`, contratos de eventos versionados y outbox ya existen parcialmente. El outbox aún no cubre todos los productores; no bloquea definir el modelo, pero su publicación de eventos queda fuera de Prompt 37. La instrumentación de disparadores corresponde a Prompt 38 y fijar versión en ejecuciones a Prompt 40.
- **37.1 completada:** `src/lib/automation-workflows.ts` añade estados tipados y validación Zod del DTO/grafo: congruencia tipo/subtipo, parámetros, un trigger, referencias, IDs, ciclos y alcanzabilidad. El lector legacy `normalizeFlow()` permanece sin cambio para no descartar datos existentes.
- **Prueba de la intervención:** `pnpm exec vitest run tests/unit/automation-workflow-model.test.ts --maxWorkers=1` — 9/9 pasan.
- **37.2 completada:** modelos Drizzle y migraciones `0140_automation_workflow_model.sql` + `0141_automation_workflow_tenant_fk.sql`; `pnpm db:guard` pasa. `pnpm db:migrate` se ejecutó solo en el contenedor confirmado como `postgres/zorro_test`; la consulta de catálogo confirmó ambas tablas.
- **Bloqueo conocido del generador:** `pnpm db:generate --name automation_workflow_model` no pudo ejecutarse porque el snapshot preexistente `drizzle/meta/0004_snapshot.json` está malformado. No se reemplazó ni reconstruyó ese artefacto; se creó/revisó la migración aditiva y `db:guard` valida journal/SQL.
- **37.3–37.5 completadas:** servicio con import legacy idempotente, versiones inmutables, draft separado, publicación transaccional, archive no destructivo y lector runtime solo de publicaciones activas. API existente preservada, `PUT` guarda draft y `POST /api/automation-flows/publish` publica. El editor distingue guardar/publicar.
- **Verificación de servicio:** `automation-workflow-service.test.ts` ejecutado en el contenedor `postgres/zorro_test` — 2/2 (legacy import, drafts/publicaciones, aislamiento y constraint FK compuesto).
- **Verificación de modelo/editor:** `automation-workflow-model.test.ts` + `automation-flows.test.ts` — 24/24.
- **37.6 completada:** `db:guard`, typecheck, lint (0 errores; 3 warnings previos), full unit suite (2,513 passed/2 skipped por DB flag) y `pnpm build` aprobados. Build exit 0.
- **Riesgo no crítico para el Prompt 37:** `drizzle-kit generate` sigue sin leer el snapshot preexistente `0004`; las migraciones 0140/0141 fueron revisadas manualmente y aplicadas/probadas en `zorro_test`. Resolver el snapshot antes de depender de generación automática en una tarea futura.
- **Siguiente tarea del plan:** Prompt 38. Preflight requerido: producers de `contact.created`, `message.received`, `lead.created`, `lead.stage.changed` y dispatcher/outbox no están conectados completamente; registrar y corregir esa dependencia antes de consumirlos desde workflows.

## Convenciones de este archivo

- No se usan porcentajes de avance: una iniciativa vale 0 o 1 según los criterios anteriores.
- No se considera progreso añadir documentación nueva sobre una iniciativa ya hecha sin verificación nueva.
- Los cambios funcionales ajenos a este roadmap no alteran la tabla; se registran en `docs/TECHNICAL_DEBT.md` si generan deuda.
