# Modelo versionado de automatizaciones

**Prompt:** 37 — Modelo de automatizaciones
**Estado:** especificación previa a implementación
**Base:** conservar el monolito Next.js/PostgreSQL/Drizzle y el ejecutor actual.

## Problema observado

Los flujos visuales existen (`src/lib/automation-flows.ts`, `src/server/automation-flows/service.ts` y `/api/automation-flows`), pero se persisten como un arreglo JSON mutable dentro de `integration.credentials`. El parser elimina nodos/aristas inválidos en silencio; la API valida campos individuales, pero no valida la congruencia tipo/subtipo, referencias, duplicados, ciclos ni alcanzabilidad. No existe separación entre borrador y versión activa.

## Alcance

- Añadir almacenamiento tenant-scoped de workflows y versiones, manteniendo los IDs lógicos de los flujos existentes.
- Definir estados del workflow (`draft`, `active`, `paused`, `archived`) y de cada versión (`draft`, `published`, `superseded`). Las versiones publicadas son inmutables; editar crea una nueva revisión de borrador.
- Validar con Zod la forma de nodos, parámetros y conexiones que ya soporta el editor.
- Rechazar grafos inválidos: IDs duplicados, referencia rota, autociclo, ciclo general, más de un trigger, trigger con entradas, nodos inalcanzables y ausencia de acciones.
- Añadir operaciones tenant-scoped para listar borradores, guardarlos, publicarlos y archivar un workflow.
- Importar de forma compatible los flujos legacy desde `integration.credentials.flows`, preservando IDs, datos y comportamiento activo actual.
- Mantener el ejecutor legacy en una fachada que consulte únicamente las versiones publicadas activas. No ampliar los triggers/actions ni el modelo de ejecución en esta tarea.

## Fuera de alcance

- Conectar nuevos eventos de negocio al motor (Prompt 38).
- Añadir acciones o permisos nuevos (Prompt 39).
- Cambiar lease, retries, idempotencia, historial por paso o referencia a versión en `automation_execution` (Prompt 40).
- Rediseñar el constructor visual (Prompt 41) o el panel de historial (Prompt 42).
- Mover el worker a Temporal, Redis o una cola externa.

## Modelo de datos

- `automation_workflow`: PK técnica, `organization_id`, `workflow_key` estable (ID que usa la UI existente), nombre, estado, punteros a versión actual de borrador/publicada, actor y timestamps. Unique `(organization_id, workflow_key)`.
- `automation_workflow_version`: PK técnica, `organization_id`, FK compuesta `(organization_id, workflow_id)` al workflow, número de versión creciente, estado, definición JSON validada, SHA-256 del contenido, creador, fechas. Unique `(organization_id, workflow_id, version)` y un solo borrador vigente por workflow.
- La publicación congela la revisión de borrador y crea otra revisión editable basada en ella; no sobrescribe una versión publicada.
- Migración aditiva; no se borran ni se transforman filas `integration.credentials` durante el deploy. La importación legacy es idempotente y se efectúa al acceder a los flujos.

## Compatibilidad

- Se conserva `AutomationFlow.id`, `/api/automation-flows`, el formato de definición existente y las rutas de ejecución.
- Los datos legacy se importan como versión publicada (si `enabled`) o pausada y un borrador clon. Las definiciones legacy se conservan tal como las normaliza hoy el lector; la validación estricta se exige para borradores nuevos y al publicarlos.
- `PUT /api/automation-flows` conserva el propósito de guardar, pero ahora guarda borrador; `POST /api/automation-flows/publish` activa explícitamente una versión. El runner no ejecuta borradores.
- El modelo admite los subtipos legacy declarados. Un subtipo sin evaluador/ejecutor en el motor actual puede guardarse como draft, pero la publicación se rechaza hasta que un prompt posterior lo registre.

## Aceptación

1. Las migraciones `0140`/`0141` contienen solo tablas/índices/checks/FK tenant aditivos y `pnpm db:guard` las acepta.
2. El esquema impone tenant obligatorio, unicidad del workflow key por empresa, unicidad de versión y un único borrador vigente.
3. El contrato Zod rechaza tipos/subtipos incompatibles, configuración incompleta, aristas inválidas y ciclos.
4. Guardar conserva la versión activa; publicar crea versión inmutable y la cambia en una transacción; pausar impide nuevas ejecuciones.
5. Dos tenants pueden usar el mismo `workflow_key` sin leer, editar, publicar o borrar los datos del otro.
6. Los flujos legacy conservan IDs y no se ejecutan dos veces durante la importación.
7. Las pruebas unitarias, typecheck, lint, `db:guard` y build pasan; no se despliegan ni se aplica migración a producción.
