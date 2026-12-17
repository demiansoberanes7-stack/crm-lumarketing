# Progreso de desarrollo — Fases 8–13

Documento de seguimiento operativo del plan maestro `PLAN_FASES_08_A_13.md`.
El roadmap global y los estados de arquitectura siguen en [`../PROGRESS.md`](../PROGRESS.md).

## Preflight

- El repositorio ya contiene contexto/permisos tenant, `scoped()`, módulos parciales de contactos/leads, catálogo de eventos, outbox y worker PostgreSQL de automatizaciones.
- El outbox y el registro de triggers ya están conectados para los eventos base de contactos, mensajes y leads. `contact.updated` y `wordpress.lead.request.received` siguen deliberadamente sin trigger visual.
- `automation_execution` ya persiste seguimientos y tiene dedupe/recuperación; los flujos visuales se persisten aún en `integration.credentials` como JSON mutable y no tienen versión publicada independiente.
- Gates observados al iniciar esta sesión: `db:guard`, typecheck, lint y suite unitaria aprobados; el build de esa rama de trabajo aún se está verificando. Los resultados de pruebas E2E con WordPress real no están disponibles.
- Árbol Git con cambios locales extensos previos; no se limpiaron ni sobrescribieron esos cambios.

## Prompt 37 — Modelo de automatizaciones

### Intervención 1 — contrato y validador

- Estado: **completada**.
- Archivo: `src/lib/automation-workflows.ts`.
- Añade estados del workflow y de versiones, esquema Zod estricto para la definición actual y rechazo de combinaciones tipo/subtipo inválidas, configuración incompleta, IDs/referencias erróneas, múltiples triggers, nodos inalcanzables y ciclos.
- No modifica ni normaliza los registros legacy existentes.
- Verificación: `pnpm exec vitest run tests/unit/automation-workflow-model.test.ts --maxWorkers=1` — 9/9.

### Intervención 2 — modelo de datos/migración

- Estado: **completada**.
- `automation_workflow` + `automation_workflow_version`, checks de estado/versión, FK compuesta tenant y unique parcial para un único borrador vigente.
- SQL: `drizzle/0140_automation_workflow_model.sql` y `drizzle/0141_automation_workflow_tenant_fk.sql`; journal idx 139–140/when creciente.
- `pnpm db:guard` aprobada. `pnpm db:migrate` aplicado y validado en el contenedor aislado `postgres/zorro_test`; catálogo confirmó las dos tablas.
- `pnpm db:generate` se bloqueó por `drizzle/meta/0004_snapshot.json` malformado, preexistente. Se dejó intacto y se creó migración explícita revisada.

### Intervención 3 — servicio, API y editor

- Estado: **implementada; verificación final pendiente**.
- Legacy import idempotente conserva el ID/estado activo y crea una revisión de borrador. Guardar crea/supersede revisiones; publicar congela la versión, crea el siguiente borrador y actualiza estado activo/pausado en transacción.
- El runner usa solo versiones publicadas activas. `PUT /api/automation-flows` guarda drafts; `POST /api/automation-flows/publish` publica; `DELETE` archiva sin destruir historial.
- El editor existente separa Guardar borrador/Publicar y muestra versiones persistida/publicada.
- Pruebas de servicio PostgreSQL en `zorro_test`: 2/2 (legacy import, mismo workflow key por tenant, active snapshot estable, publish y rechazo de FK cruzada). Modelo/UI: 24/24.

### Cierre 37.6

- Estado: **Prompt 37 completado**.
- Gates: `db:guard` OK; typecheck OK; lint 0 errores (3 warnings previos de `<img>`); suite unitaria 2,513 passed y 2 skipped por DB flag; `next build` exit 0.
- PostgreSQL: migraciones 0140/0141 aplicadas en `postgres/zorro_test`; prueba real de servicio 2/2.
- Riesgo documentado: `pnpm db:generate` no puede leer el snapshot `0004` preexistente; la migración manual fue revisada, guardada y probada.

## Prompt 38 — Registro de disparadores (intervención 1)

- **Preflight original:** al iniciar el Prompt 38, `contact.created` ya publicaba en catálogo/outbox; `message.received`, `lead.created` y `lead.stage.changed` aún dependían de sus caminos legacy.
- **Implementado:** `src/server/automation-triggers.ts` conecta `contact.created`, `message.received`, `lead.created` y `lead.stage.changed` a handlers reales. `contact.created` usa el nuevo trigger visual `contact_created`; `lead.created` usa `new_lead`. `contact.updated` y WordPress permanecen `pending` porque el editor no define todavía su semántica.
- **Conectado:** `inbox/ingest.ts` y `leads/stage-history.ts` guardan eventos transaccionales; el worker los publica al bus y el suscriptor llama a los handlers de automatización.
- **Pruebas:** `automation-triggers.test.ts` (5) + `automation-trigger-wiring.test.ts` (3) — 8/8.
### Intervención 2 — productores y outbox

- Estado: **implementada; verificación final pendiente**.
- Añade `src/server/events/business-outbox-worker.ts`: barrido idempotente del outbox con el patrón de workers del monolito; se registra en `src/instrumentation.ts` con el helper `start` (best-effort, no bloquea el arranque).
- Añade `subscribeAutomationTriggers()` en el registro: suscripción al bus que aplica tenant, dedupe y `status === "executable"` antes de invocar el motor; se registra también en instrumentación.
- `recordLeadCreated()` escribe `lead.created` en `business_event_outbox` en la MISMA transacción que `lead_stage_event`, sin alterar la bitácora ni los webhooks. `contact.created` ya usaba el outbox transaccional y no se duplicó.
- Pruebas: `automation-trigger-outbox.test.ts` (4); total Prompt 38 hasta ahora 12/12.
### Cierre del Prompt 38

- Estado: **integrado; verificación de la revisión actual pendiente**.
- Los cuatro eventos base están conectados y se someten a validación de tenant y dedupe antes de llegar al runner. `contact.created` y `lead.created` ya se persisten en el outbox dentro de la transacción de su entidad.
- `contact.updated` y WordPress no se activan porque el plan/editor aún no tiene trigger semántico para esos eventos; no se reportan como completados.
- La validación de WordPress en vivo y de despliegue multi-instancia sigue fuera de alcance.

## Prompt 39 — Registro de acciones

- Estado: **implementado; verificación de la revisión actual pendiente**.
- `src/server/automation-actions.ts`: cuatro acciones tipadas (`set_status`, `assign_owner`, `add_note`, `move_stage`) con esquemas Zod estrictos, permiso `contacts:write` y ejecución exclusiva mediante casos de uso públicos (`updateContact`, `addContactNote`, `moveContactToStage`). No contiene SQL ni evaluación dinámica de código.
- `executeNode` delega esas cuatro acciones al registro; se eliminó la consulta directa de lead en `move_stage`. La nueva acción `assign_owner` se añadió al contrato de nodos y al editor.
- Contexto de automatización falla cerrado: no usa un rol `admin` por defecto, exige un actor y consulta el rol vigente del autor de la revisión publicada. Si el autor deja el equipo o se degrada a `member`, la automatización deja de ejecutarse. Las rutas para leer/configurar/publicar/probar exigen `settings:read` o `settings:write`.
- La suite de acciones incluye una prueba de ausencia de actor; las pruebas de triggers cubren altas separadas de contacto y lead, y las de modelo permiten publicar ambos subtipos.

### Verificación tras cerrar los detalles

- **Pendiente:** los cambios de esta revisión aún no han pasado `db:guard`, typecheck, lint, suite completa ni build.
- El intento local de ejecutar pruebas fue bloqueado por el entorno de herramientas: no están disponibles `pnpm`, `node` ni `corepack`, y el repositorio no tiene `node_modules`. No se marca ningún gate como aprobado por ese intento.
- El árbol de trabajo ya tenía muchos cambios previos; mantenerlos intactos y no crear commits.

## Criterios para cerrar Prompt 37

- Esquemas por tenant y versiones con constraints aditivos.
- Un grafo inválido nunca se guarda/publica; un borrador no cambia el flujo activo.
- La publicación conserva versiones previas inmutables y abre un nuevo borrador.
- IDs y definiciones de flujos existentes siguen funcionando después de migración lazy.
- Gates pertinentes y migración en `zorro_test` pasan; no se aplica migración a producción.
