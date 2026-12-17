# Registro de decisiones de arquitectura

> **Estado:** decisiones históricas ya vigentes + decisiones **propuestas** para la arquitectura objetivo. Ninguna propuesta implica código implementado; se ejecutan solo cuando su iniciativa del roadmap tenga spec aprobada.
> **Fuente:** auditorías `CURRENT_STATE.md`, `MODULE_DEPENDENCIES.md`, `DATABASE_SCHEMA.md`, ADR-001/ADR-002 y `docs/PENDIENTES.md`.
> **Convención:** `Aceptada` = ya rige el repositorio; `Propuesta` = recomendación documental a confirmar antes de implementar; `Pendiente de dato` = requiere inspección de datos o credenciales.

## Decisiones históricas vigentes

| Id | Decisión | Estado | Consecuencia |
|---|---|---|---|
| ADR-001 | Canales extra (Instagram, Messenger, TikTok, comentarios, marketplace) son conectores opcionales, apagados por defecto y detrás de bandera `CHANNELS` | Aceptada | `docs/adr-001-canales-opcionales.md`; CI prueba apagado/encendido; el núcleo no depende de ellos |
| ADR-002 | Conectores de agenda (Google/Meet/Zoom/enlace fijo) se aíslan tras adaptador y bandera `AGENDA` | Aceptada | `docs/adr-002-conectores-de-agenda.md`; la migración se aplica igual aunque el módulo esté off |
| D-01 | Proveedor de transcripción: adaptador compatible `cloud`/`self-hosted`, apagado por defecto mientras no haya elección del dueño | Aceptada por defecto | `TRANSCRIPTION` no se activa en el despliegue base |
| D-02 | Alcance del rol `member`: solo registros asignados en expedientes, contactos y conversaciones | Aceptada por defecto | Los filtros de asignación viven en los servicios, no en cada UI |
| D-03 | Borrado de cotización aceptada con proyecto/orden vinculados: bloquear con 409 | Aceptada por defecto | La integridad comercial prevalece sobre el borrado conveniente |
| D-04 | Movimiento de etapa por palabra clave: silencioso, sin mensaje automático | Aceptada por defecto | Evita enviar texto no solicitado al cliente |

## Decisiones propuestas para la arquitectura objetivo

### D-05 — Estado `borrador` del catálogo vs `CHECK` de la migración

- **Estado:** Aceptada e implementada en código (2026-12-15). Migración `0135` y CHECK en `schema.ts`; pendiente solo la verificación en BD de prueba y en vivo (`specs/029`).
- **Contexto:** `0093_inventario_ficha.sql` crea `catalog_product_estado_check` con `disponible|reservado|vendido|rentado|retirado`. `src/lib/catalog-schema.ts::INVENTARIO_ESTADOS` incluye también `borrador`, y el cliente guarda borradores con ese valor. `schema.ts` no declara el CHECK, por lo que `db:guard` no detecta la divergencia.
- **Decisión recomendada:** tratar los siete estados como contrato canonical y alinear la restricción SQL mediante migración **aditiva** (recrear el CHECK con la lista completa), sin borrar ni reescribir filas; agregar el CHECK también al modelo Drizzle y una prueba que compare ambos.
- **Alternativas descartadas:** quitar `borrador` del enum (rompe el guardado de borradores existentes); eliminar el CHECK (pierde integridad en BD).
- **Requiere:** comprobación de la BD de destino antes de aplicar; iniciativa R-12. Riesgo medio.

### D-06 — Aislamiento multiempresa en base de datos

- **Estado:** Propuesta (requiere prueba multi-tenant previa).
- **Contexto:** predomina `organization_id` + `scoped()`; no hay RLS y las FKs apuntan a IDs globales sin clave compuesta.
- **Decisión recomendada:** mantener PostgreSQL self-hosted; reforzar primero las FKs compuestas/validaciones de tenant en los servicios multi-parent y cubrirlo con pruebas entre dos organizaciones. Evaluar RLS en una decisión posterior si las pruebas muestran que la capa de aplicación no basta; no introducir RLS "por defecto" sin medir impacto en consultas y migraciones.
- **Alternativas descartadas:** separar una BD por negocio (costo operativo y migraciones); pasar a un servicio externo multi-tenant (rompe soberanía del núcleo).
- **Iniciativa:** R-11. Riesgo alto.

### D-07 — Unicidades de membresía y lead principal

- **Estado:** Propuesta (pendiente de revisión de datos).
- **Contexto:** `member` no declara unique `(organization_id,user_id)`; `lead.is_primary` permite varios leads principales por contacto.
- **Decisión recomendada:** agregar unique `(organization_id,user_id)` en `member` y unique parcial de `is_primary=true` por `(organization_id,contact_id)` solo después de inspeccionar datos y limpiar duplicados de forma controlada. Nunca añadir una constraint que falle en una BD con datos vivos sin plan de reconciliación.
- **Alternativas descartadas:** deduplicar en aplicación sin constraint (vuelve a fallar por concurrencia); borrar leads duplicados automáticamente (riesgo de pérdida).
- **Iniciativa:** R-14. Riesgo medio.

### D-08 — Dependencias y código Temporal

- **Estado:** Propuesta.
- **Contexto:** hay paquetes `@temporalio/*` y `src/server/temporal/` con worker/cliente; `instrumentation.ts` no inicia un Temporal worker y `automation-queue` invoca la activity directamente.
- **Decisión recomendada:** no activar un proceso Temporal adicional. Tratar el código actual como scaffolding inactivo hasta que una spec demuestre una necesidad de durabilidad que las colas PostgreSQL no cubran; en ese caso, decidir con ADR nueva y medir costo operativo.
- **Alternativas descartadas:** activar Temporal solo porque las dependencias existen; eliminar el código sin especificación (puede tener valor histórico).
- **Iniciativa:** R-05. Riesgo medio.

### D-09 — Eventos persistentes como contrato único

- **Estado:** Propuesta.
- **Contexto:** colas separadas para turnos IA, webhooks entrantes, automatizaciones y webhooks salientes; bus SSE en memoria.
- **Decisión recomendada:** converger en un contrato de evento en PostgreSQL con idempotencia, lease, reintentos y auditoría; SSE pasa a ser proyección. No introducir Redis/Kafka/SQS en el núcleo sin ADR nueva.
- **Consecuencias:** los productores publican antes de efectos externos; los consumidores son manejadores registrados por dominio; el catch-up se hace desde el log.
- **Iniciativas:** R-05, R-06. Riesgo alto.

### D-10 — Registro centralizado de integraciones

- **Estado:** Propuesta.
- **Contexto:** `inbox/send.ts` concentra credenciales, payloads y firmas de múltiples proveedores; hay firma/construcción de URL repetida.
- **Decisión recomendada:** un registro de capacidades tipadas por dominio; cada proveedor implementa un adaptador con cifrado, firma, allowlist, reintento, timeout y diagnóstico. Los dominios nunca construyen la URL ni manejan el token.
- **Consecuencias:** `inbox/send.ts` queda como fachada de dominio; las pruebas de integración se organizan por capacidad, no por archivo gigante.
- **Iniciativas:** R-07, R-08. Riesgo alto.

### D-11 — Herramientas de IA autorizadas

- **Estado:** Propuesta.
- **Contexto:** `ai/actions.ts` define acciones y `ai/pipeline.ts` las ejecuta con llamadas directas a dominios; MCP ya tiene permisos y auditoría; el laboratorio usa cliente sintético.
- **Decisión recomendada:** un `AgentTools` con esquema Zod, `scope`, rol, dominio dueño, ejecutor y degradación. Sin herramienta autorizada, el modelo degrada a `reply`/`none`. El laboratorio no puede invocar proveedores reales y el copiloto solo puede leer fuentes declaradas.
- **Consecuencias:** cada invocación queda auditada con correlation ID; se eliminan escrituras directas del pipeline de IA a tablas de otros dominios.
- **Iniciativas:** R-09, R-10. Riesgo alto.

### D-12 — Límites de módulos

- **Estado:** Aceptada en ejecución (parcial). Existen `src/modules/shared/**` y el módulo `contacts` iniciado; la verificación final de límites depende de R-01/R-02.
- **Contexto:** imports cruzados detectados entre inbox, IA, automatización, cotizador y proyectos; dos módulos con nombre `pipeline`.
- **Decisión recomendada:** un dominio no importa otro dominio: colaboración mediante contratos públicos o eventos persistentes. Shared kernel se limita a auth/tenant/errors/events/contracts. Un test de arquitectura falla si aparece un import prohibido o una escritura de tabla ajena.
- **Consecuencias:** el `serializeMessage` compartido se mueve al kernel; la conversión cotización→proyecto pasa por un caso de uso de dominio; los ciclos se rompen antes de unificar eventos.
- **Iniciativas:** R-01, R-02, R-03, R-04. Riesgo medio.

### D-13 — Versionado de workflows de automatización

- **Estado:** Aceptada para Prompt 37.
- **Contexto:** el editor y runner existentes comparten flujos guardados como JSON mutable en `integration.credentials`; no hay separación entre borrador y versión activa.
- **Decisión:** añadir tablas tenant-scoped de workflow/versiones (migraciones aditivas 0140/0141 con FK compuesta). Una definición publicada es inmutable; guardar crea una revisión draft nueva; publicar congela esa revisión y conserva las anteriores. El runner lee solo la versión publicada activa. Los flujos legacy se importan de forma idempotente conservando sus `id` y estado activo; la columna JSON legacy no se elimina en esta intervención.
- **Consecuencias:** nueva migración aditiva; ejecución/steps y referencia de versión en `automation_execution` se dejan para Prompt 40; disparadores conectados al catálogo versionado se dejan para Prompt 38.
- **Iniciativa:** Prompt 37 / `specs/034-automation-workflow-model`. Riesgo medio.

## Plantilla para decisiones futuras

Al proponer una nueva decisión se registra: **Id**, **Estado**, **Contexto** (hecho observable de una auditoría), **Decisión**, **Consecuencias**, **Alternativas descartadas**, **Iniciativa del roadmap** y **Riesgo**. Si cambia una decisión aceptada, se añade una entrada nueva que la reemplaza: no se reescribe la historia.
