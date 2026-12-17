# Deuda técnica consolidada — monolito modular

> **Estado (actualizado 2026-12-15):** inventario derivado de `f6a87c9`. Parte de la deuda ya tiene correcciones parciales en el árbol de trabajo; el estado durable está en `docs/PROGRESS.md` y en los specs `025`–`028`. Las filas siguientes describen el hallazgo original y se marcan como parciales cuando el código ya avanzó.
> **Fuentes:** `docs/architecture/CURRENT_STATE.md`, `docs/architecture/MODULE_DEPENDENCIES.md`, `docs/architecture/DATABASE_SCHEMA.md`. Histórico anterior: `docs/deuda-tecnica.md` (base `5ce91e2`, secciones B1–B13 y A-01…A-16).
> **Convención:** prioridad y riesgo equivalen a la de `docs/ROADMAP.md`. Una deuda puede estar ya resuelta en el código actual; cuando no se pudo verificar, se marca como **histórica / requiere comprobación** y no se afirma que siga abierta.

## Correcciones parciales ejecutadas en esta sesión

- `T-24`: existe `business_audit_log`, `src/server/audit/service.ts` y auditoría de contactos/etapas/equipo (`specs/027`), pero aún no está unificada con MCP/IA.
- `T-08`: corregido en código por `0135_catalog_product_estado_borrador.sql` y el CHECK en `schema.ts` (`specs/029`); falta verificación en BD de prueba.
- `T-09`, `T-10`, `T-11`, `T-12`, `T-13`: **sin cambios**; R-13/R-11/R-14 siguen pendientes.
- `T-15`: el vault centraliza cifrado y resúmenes (`specs/026`), pero las filas legacy en claro no se migraron; firma/allowlist/reintentos siguen abiertos.
- `T-01` a `T-07`, `T-19` a `T-23`, `T-25`: **sin cambios** salvo el inicio del módulo Contactos dentro de R-02.

## 1. Deuda de fronteras y dependencias

| Id | Hallazgo | Evidencia | Prioridad | Dependencia | Riesgo | Iniciativa |
|---|---|---|---|---|---|---|
| T-01 | Ciclo de imports `inbox/send.ts → inbox/ingest.ts → ai/trigger → ai/queue → ai/pipeline → inbox/send` | `MODULE_DEPENDENCIES.md` §Ciclos | P0 | R-02 | Alto | R-03 |
| T-02 | Ciclo mixto `automation-events ↔ automation-queue` resuelto con import dinámico | `MODULE_DEPENDENCIES.md` §Ciclos | P1 | R-02 | Medio | R-04 |
| T-03 | `ai/pipeline.ts` concentra 1.057 líneas y depende de inbox, catálogo, agenda, cotizador y leads | `MODULE_DEPENDENCIES.md` §Complejidad | P1 | R-02, R-07 | Alto | R-09 |
| T-04 | `inbox/send.ts` concentra 1.756 líneas, credenciales y payloads de 9 proveedores | `MODULE_DEPENDENCIES.md` §Complejidad | P1 | R-02 | Alto | R-07, R-08 |
| T-05 | Dos módulos llamados `pipeline` (`server/pipelines.ts` y `server/leads/pipeline.ts`) con límite semántico confuso | `MODULE_DEPENDENCIES.md` §Duplicaciones | P2 | R-02 | Medio | R-02 |
| T-06 | Helper `dashboardRange` importado desde `server/dashboard/metrics.ts` por GA4 y comercial | `MODULE_DEPENDENCIES.md` §Duplicaciones | P2 | R-02 | Bajo | R-15 |
| T-07 | Clientes UI de 1.622 / 1.179 / 1.090 líneas (catálogo, pipeline, contactos) | `MODULE_DEPENDENCIES.md` §Complejidad | P3 | R-02 | Medio | R-18 |

## 2. Deuda de datos e integridad

| Id | Hallazgo | Evidencia | Prioridad | Dependencia | Riesgo | Iniciativa |
|---|---|---|---|---|---|---|
| T-08 | `catalog_product_estado_check` (migración `0093`) no incluye `borrador`, pero Zod/UI sí | `DATABASE_SCHEMA.md` §Hallazgos; corregido en `0135` (`specs/029`) | P0 | — | Medio | R-12 |
| T-09 | `google_ads_metric` sin unique por `(org,campaign,ad_group,date)`; upsert por SELECT `FOR UPDATE` sin fila bloqueable | `DATABASE_SCHEMA.md` §Hallazgos; `src/app/api/google-ads/metrics/route.ts` | P1 | — | Medio | R-13 |
| T-10 | No hay RLS ni FKs compuestas por tenant; FKs simples por ID global no garantizan mismo `organization_id` | `DATABASE_SCHEMA.md` §Aislamiento | P1 | R-02 | Alto | R-11 |
| T-11 | `member` sin unique `(organization_id,user_id)`; `lead.is_primary` sin unique parcial por contacto | `DATABASE_SCHEMA.md` §Hallazgos | P2 | — | Medio | R-14 |
| T-12 | `message.wa_message_id` UNIQUE global, sin alcance tenant/proveedor | `DATABASE_SCHEMA.md` §Campos repetidos | P2 | R-11 | Medio | R-11 |
| T-13 | CHECK de migraciones ausentes en el modelo Drizzle; `db:guard` no detecta paridad modelo/SQL | `DATABASE_SCHEMA.md` §Hallazgos | P1 | — | Medio | R-11 |
| T-14 | `email_account` guarda el mismo password en dos tripletas cifradas (SMTP/IMAP) | `DATABASE_SCHEMA.md` §Campos repetidos | P3 | R-08 | Medio | R-08 |
| T-15 | `integration.credentials` y `data_cleanup_backup.records` conservan JSON en claro por compatibilidad junto a columnas cifradas | `DATABASE_SCHEMA.md` §Campos repetidos | P2 | R-08 | Alto | R-08 |
| T-16 | `project_quote` y `service_order` linkan quote/proyecto sin constraint que force coincidencia de proyecto | `DATABASE_SCHEMA.md` §Campos repetidos | P2 | R-02 | Medio | R-11 |
| T-17 | Histórico: `expense.proveedor` texto libre frente a tabla `supplier` (B4) | `docs/deuda-tecnica.md` §1 | P2 | R-02 | Medio | Requiere comprobación |
| T-18 | Histórico: `projectTask.estado` con `pendiente`/`no_empezado` para el mismo hecho (B3) | `docs/deuda-tecnica.md` §1 | P2 | — | Bajo | Requiere comprobación |

## 3. Deuda de integraciones, eventos y IA

| Id | Hallazgo | Evidencia | Prioridad | Dependencia | Riesgo | Iniciativa |
|---|---|---|---|---|---|---|
| T-19 | Bus SSE en memoria por proceso; no es fuente de verdad ni fan-out distribuido | `CURRENT_STATE.md` §APIs | P1 | R-05 | Medio | R-06 |
| T-20 | Cuatro colas PostgreSQL con contratos parecidos en lugar de un event log único | `CURRENT_STATE.md` §Procesos de fondo | P1 | R-03, R-04 | Alto | R-05 |
| T-21 | Firma de webhooks y construcción de URLs repetida entre adaptadores | `CURRENT_STATE.md` §Integraciones | P1 | R-07 | Alto | R-08 |
| T-22 | Dependencias `@temporalio/*` y `src/server/temporal/` no cableados al arranque; automatizaciones ejecutan activity directa | `CURRENT_STATE.md` §Incompleto; `src/instrumentation.ts` | P2 | R-05 | Medio | Decisión D-08 |
| T-23 | Sin registro único de herramientas IA: acciones del modelo dispersas en `ai/actions.ts` y `ai/pipeline.ts` con ejecución directa | `CURRENT_STATE.md` §IA | P1 | R-02, R-07 | Alto | R-09 |
| T-24 | Auditoría MCP existe pero la de acciones in-process del agente no está unificada | `CURRENT_STATE.md` §MCP/IA; `specs/027` (parcial) | P1 | R-09 | Medio | R-10 |
| T-25 | Historial: métricas comerciales duplicadas y filtros ignorados (B1, B5, B6) | `docs/deuda-tecnica.md` §1 | P2 | R-02 | Medio | R-15 |

## 4. Deuda histórica no confirmada en el snapshot actual

Estos elementos provienen de `docs/deuda-tecnica.md` sobre `5ce91e2`. El repositorio ha avanzado (incluye `project_quote`, `service_order`, productores de atribución), por lo que **no se afirma que sigan abiertos** sin una verificación nueva:

- `createChargeFromQuote` sin llamadas (M1); `commercial-hub`, `analytics-client`, `payments-section`, `expenses-section` y `GOOGLE_SCOPE` como código muerto (M2–M6).
- Tablas inertes sin productores: `ad_set`, `ad_creative`, `offer`, `sync_state`, `experiment*`, `qualification_criteria`, `loss_reason` (sección 3 del documento histórico).
- Columnas muertas: `email_account.signature`, `ai_model`, `lead.qualified_at`, `message.provider_account`, `project.next_meeting_at`, entre otras.
- Restricción `lead_contact_uq` que impedía multi-oportunidad: el esquema actual ya usa `is_primary` y admite varios leads; queda como evidencia de que la deuda puede haberse cerrado.

Regla: si una de estas se vuelve a encontrar en el snapshot vigente, se promueve a T-* con evidencia de `src/`; si no, permanece aquí como contexto histórico.

## 5. Principios para no aumentar la deuda

1. Un módulo nuevo se crea con dueño de datos, contrato público y tests de límite en la misma spec; sin eso no se considera módulo.
2. Toda tabla nueva lleva `organization_id` con FK y cuya relación multi-parent valide el mismo tenant en el servicio dueño.
3. Todo proveedor nuevo entra por el registro de integraciones; se prohíbe un `fetch` directo desde un dominio.
4. Toda herramienta de IA nueva entra por `AgentTools` con scope, dueño y auditoría; sin esos campos no se registra.
5. Todo efecto externo se encola antes de ejecutarse; si no hay evidencia de reintento e idempotencia, la feature no está terminada.
6. Las duplicaciones de cálculo y de DTO se corrigen en la misma spec que las introdujo; no se dejan para "después".
7. A medida que se cierran iniciativas, `docs/PROGRESS.md` es la única fuente de estado y `docs/ROADMAP.md` la única fuente de prioridad.
