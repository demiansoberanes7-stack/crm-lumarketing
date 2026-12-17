# Registro de cambios de desarrollo — Fases 8–13

## Prompt 37 — Modelo de automatizaciones

### 37.1 — contrato estricto de grafo

- Añade tipos explícitos para estados de workflows y revisiones.
- Añade validador Zod compatible con los nodos existentes; rechaza grafos cíclicos, huérfanos, referencias rotas, múltiples triggers y parámetros de acción incompletos.
- Mantiene `normalizeFlow()` legacy intacto para no invalidar flujos ya guardados.
- Prueba: `tests/unit/automation-workflow-model.test.ts` (9/9).

### 37.2 — almacenamiento versionado y aislamiento

- Añade tablas tenant-scoped `automation_workflow` y `automation_workflow_version` con migraciones aditivas 0140/0141, FK compuesta tenant, versión positiva, estado restringido, versiones únicas y un borrador por workflow.
- Migración aplicada solo al contenedor aislado `postgres/zorro_test`; `db:guard` y catálogo de tablas pasan.
- `drizzle-kit generate` no pudo leer el snapshot previo 0004, que ya estaba malformado; se conservó y se revisó SQL/journal explícitos.

### 37.3–37.5 — servicio, API y editor

- Añade import legacy idempotente, revisiones draft/publicadas, hashes de definición y publicación transaccional con clon editable posterior.
- `PUT /api/automation-flows` conserva su ruta y guarda borrador; `POST /api/automation-flows/publish` activa una versión; `DELETE` archiva y mantiene historial.
- La lectura del runner se limita al snapshot activo. El editor muestra las versiones y distingue guardar borrador/publicar.
- Verificación PostgreSQL aislada: 2/2; pruebas de modelo/editor: 24/24.
- Gates de cierre: `db:guard`, typecheck, lint, full unit suite (2,513 passed/2 skipped) y build exit 0.

## Prompt 38 — Registro de disparadores (intervención 1)

- Añade `src/server/automation-triggers.ts`: registro tipado de los eventos del catálogo contra el motor, con estados `executable`/`pending`, dedupe tenant+eventId y validación de tenant.
- Conecta `message.received` (inbox) y `lead.stage.changed` (stage-history) al catálogo versionado antes de invocar los handlers existentes; no sustituye caminos ni ejecuta borradores.
- Pruebas nuevas: `automation-triggers.test.ts` y `automation-trigger-wiring.test.ts` (8/8).

### Intervención 2 — productores y outbox

- Añade worker del outbox de eventos de negocio (`publishPendingOutboxEvents`) y su arranque best-effort en instrumentación.
- Añade suscripción `subscribeAutomationTriggers()` al bus: filtra tenant, dedupe por evento y degrada los tipos `pending` sin inventar handlers.
- `lead.created` se persiste en el outbox en la misma transacción que la bitácora de etapas; `contact.created` conserva su camino transaccional previo.
- Prueba: `automation-trigger-outbox.test.ts` (4/4).

## Prompt 39 — Registro de acciones

- Añade `src/server/automation-actions.ts` con cuatro acciones tipadas y validadas (Zod), permiso explícito y ejecución solo por casos de uso de dominio; prohíbe SQL y evaluación de código.
- Refactoriza `executeNode` para usar el registro; elimina la consulta directa de lead en `move_stage`.
- Añade la acción `assign_owner` al contrato de flujos y al editor visual.
- Prueba: `automation-actions.test.ts` (6/6).
