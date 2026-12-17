# Arquitectura objetivo — monolito modular

> **Estado (actualizado 2026-12-15):** propuesta documental con implementación parcial de la Fase 0/1. El documento original no modifica código ni esquemas; el trabajo posterior sí añadió `business_audit_log` y módulos/kernel. Ninguna fase está cerrada.
> **Base:** `docs/architecture/CURRENT_STATE.md`, `docs/architecture/MODULE_DEPENDENCIES.md` y `docs/architecture/DATABASE_SCHEMA.md` (snapshot `f6a87c9`, 15 dic 2026).
> **Relación con el presente:** hoy existe un monolito Next.js funcional con dependencias entre dominios, colas PostgreSQL por feature y adaptadores de proveedor repetidos. La arquitectura objetivo conserva **una sola unidad desplegable** y endurece los límites internos; no propone microservicios ni cambia la base de datos por sistema externo.

## 1. Principios rectores

1. **Monolito modular, no microservicios.** Se mantiene Next.js App Router + Node workers + PostgreSQL en un solo despliegue. Un módulo es una frontera de código y de propiedad de datos, no un proceso nuevo. El costo operativo actual (VPS pequeño, CI de 4 gates) no justifica separación de servicios.
2. **Servicios de dominio como única puerta de escritura.** Cada módulo expone operaciones de aplicación (casos de uso), no tablas abiertas ni funciones internas. Las rutas API, MCP, workers y el agente llaman a esos servicios, nunca a repositorios de otro dominio.
3. **Eventos persistentes antes que buses en memoria.** La comunicación entre módulos ocurre mediante eventos duraderos en PostgreSQL con idempotencia y reintento. El bus SSE actual es una proyección de lectura, no la fuente de verdad. Las colas existentes (`agent_turn`, `inbound_webhook_event`, `automation_execution`, `outbound_delivery`) convergen conceptualmente en un único contrato de event log/outbox.
4. **Integraciones centralizadas.** Un solo registro de adaptadores concentra credenciales cifradas, verificación de firma, reintentos, timeouts y diagnóstico. Los dominios piden capacidades ("enviar texto", "listar eventos", "publicar reseña"), no manejan SDKs de proveedores.
5. **IA con herramientas autorizadas.** El modelo nunca escribe directamente en la BD ni llama a proveedores. Solo puede invocar un registro de herramientas con `scope`, permiso de rol, validación Zod, auditoría y degradación determinista. El Laboratorio usa datos sintéticos y un sender bloqueado; no comparte credenciales reales.
6. **Aislamiento multiempresa en dos capas.** `organization_id` + `scoped()` en aplicación y, como objetivo, FKs/políticas que impidan mezclar tenants también en la base. Las pruebas incluyen siempre un caso entre dos organizaciones.
7. **Migración por estrangulamiento interno.** Se mueve una frontera a la vez, con los gates actuales (`db:guard`, typecheck, lint, test, build) y E2E con mocks. Ningún cambio de arquitectura rompe el despliegue actual.

## 2. Mapa objetivo

```mermaid
flowchart TB
  subgraph Clients[Clientes]
    UI[UI Next.js]
    PublicAPI[API REST / MCP / webhooks]
    Workers[Workers in-process]
  end

  subgraph Kernel[Núcleo compartido - Shared Kernel]
    Auth[Auth y permisos]
    Tenant[Tenant y scoped]
    Events[Event log y outbox]
    Errors[Errores tipados y diagnóstico]
    Contracts[Contratos Zod y DTO]
  end

  subgraph Domains[Servicios de dominio]
    Contacts[Contactos]
    Inbox[Conversaciones]
    Sales[Ventas: pipeline y cotizaciones]
    Agenda[Citas]
    Projects[Proyectos y órdenes]
    Catalog[Propiedades e inventario]
    Ads[Publicidad y atribución]
    AI[IA: agente, copiloto, laboratorio]
  end

  subgraph Integration[Integraciones centralizadas]
    Registry[Registro de adaptadores]
    Secrets[Credenciales cifradas por org]
    Delivery[Firma, reintentos y auditoría]
    Providers[Meta / WAHA / Zernio / Google / ML / correo / LLM]
  end

  subgraph Store[Persistencia]
    PG[(PostgreSQL)]
    Media[(MEDIA_DIR)]
  end

  UI --> PublicAPI
  PublicAPI --> Domains
  Workers --> Domains
  Domains --> Kernel
  Domains --> Registry
  Registry --> Secrets
  Registry --> Delivery
  Delivery --> Providers
  Domains --> Events
  Events --> PG
  Domains --> PG
  PG --> Media
  Events -.->|proyecciones SSE| UI
```

## 3. Límites de módulos

| Módulo | Responsabilidad | Datos de propiedad | Puede importar | No puede importar |
|---|---|---|---|---|
| **Contactos** | Alta, ficha, notas, consentimiento, asignación y cartera de clientes | `contact`, `contact_note`, `contact_consent_event`, historial de asignación | Kernel, Integraciones (solo lectura de identidad) | Inbox, Ventas, Proyectos, IA directamente |
| **Conversaciones** | Ingesta idempotente, hilos, mensajes, media y ventana de respuesta | `conversation`, `message`, `media_asset`, `inbound_webhook_event` | Kernel, Contactos (contrato público), Integraciones, IA (evento) | Escritura directa de leads/ventas/citas; adaptadores de proveedor |
| **Ventas** | Oportunidades, etapas, cotizaciones y conversión a proyecto | `pipeline`, `pipeline_stage`, `lead`, `quote`, `quote_item`, `project_quote` | Kernel, Contactos y Catálogo (contratos), Proyectos (contrato de conversión) | Inbox, IA, proveedores, SQL de proyectos |
| **Citas** | Disponibilidad, agenda, citas y sincronización de calendario | `booking`, `calendar_settings`, `offered_slot`, credenciales de calendario | Kernel, Contactos/Ventas (contratos), Integraciones | Proyectos (excepto sincronización de tareas vía evento) |
| **Proyectos** | Proyectos, expediente, tareas, partidas y órdenes de servicio | `project*`, `service_order*` | Kernel, Ventas (contrato), Citas (evento de sincronización) | Cotizador, IA, proveedores |
| **Propiedades / inventario** | Catálogo, fotos, costos, sucursales, ofertas y rentas | `catalog_product`, `product_image`, `branch*`, `property_offer*`, `rental_contract` | Kernel, Integraciones (publicación) | Ventas directas, Proyectos directos |
| **Publicidad** | Campañas, insights, atribución y reporte de conversiones | `campaign*`, `ad_*`, `attribution_event`, `campaign_insight`, `google_ads_metric` | Kernel, Integraciones, Contactos (evento de atribución) | Inbox, Cotizador, IA |
| **IA** | Turnos del agente, prompts, acciones autorizadas, copiloto y laboratorio | `agent_turn`, tablas del laboratorio y copiloto | Kernel, Registro de herramientas, contratos de dominio | Adaptadores de proveedores, SQL de otros dominios |

### Reglas de dependencia

- **R1 — Dirección única.** `UI/API/workers → servicios de aplicación → dominio → infraestructura`. Las flechas inversas están prohibidas.
- **R2 — Un dominio no importa otro dominio.** La colaboración ocurre por contratos públicos explícitos (`contracts/`) o por eventos persistentes. Quedan prohibidos los imports cruzados detectados en la auditoría: `ai/pipeline → inbox/send`, `quotes/service → projects/from-quote` (debe pasar por un caso de uso de conversión), `inbox/send → inbox/ingest` (mover DTO a shared kernel).
- **R3 — Shared kernel mínimo.** Solo `auth`, `tenant`, `errors`, `events`, `contracts` y utilidades puras. No crece con falsos "helpers" de dominio; cada adición requiere decisión registrada.
- **R4 — Un escritor por tabla.** Solo el módulo propietario ejecuta `INSERT/UPDATE/DELETE`. Otros dominios leen mediante queries de contrato o proyecciones.
- **R5 — Proveedores detrás del registro de integraciones.** Ningún módulo construye URLs de Meta, Zernio, Google, Zoom, Mercado Libre o SMTP; pide una capacidad tipada.
- **R6 — Persistencia del trabajo.** Toda operación de efecto externo (enviar, agendar, publicar, cobrar) se encola primero en PostgreSQL y se ejecuta con idempotencia; nunca depende solo de memoria del proceso.
- **R7 — Tools de IA autorizadas.** Toda acción del modelo pasa por un registro con `scope`, rol, Zod y auditoría; sin tool, se degrada a `reply`/`none`. El sandbox del Laboratorio no puede llamar proveedores reales.
- **R8 — Contrato de tenant en cada frontera.** Todo caso de uso recibe `organizationId` del contexto autenticado y valida que las entidades referenciadas pertenezcan al mismo tenant, incluso cuando la FK simple lo permita.
- **R9 — Pruebas de límite.** Hay un test de arquitectura que falla si aparece un import cruzado o un `UPDATE` de tabla ajena, y una prueba E2E con dos organizaciones para cada flujo multi-parent.

## 4. Eventos persistentes

**Objetivo:** un contrato único de evento con `organizationId`, `type`, `aggregateId`, `idempotencyKey`, payload validado, estado (`pending|processed|failed`), `runAt`, lease y auditoría. Los consumidores son manejadores registrados por dominio y la entrega a clientes sigue siendo SSE como proyección.

- Las implementaciones actuales ya cubren partes: `inbound_webhook_event` (entrada dedup), `agent_turn` (turnos IA), `automation_execution` (seguimientos), `outbound_delivery` (webhooks salientes). La convergencia es progresiva: primero unificar el contrato y las herramientas de observación; después unificar el almacenamiento.
- Un evento publicado se considera **durable** solo cuando su fila fue confirmada. Un consumidor confirma solo después de completar el efecto o de registrar el fallo terminal.
- Reintentos con backoff y dead-letter lógica; nunca reintentos infinitos en memoria. Ningún worker puede bloquear el arranque de Next: el patrón `start(label, worker)` actual se conserva.
- SSE mantiene `x-correlation-id`, heartbeat y límite por organización, pero deja de ser la fuente de verdad: el catch-up se hace desde el log persistente.
- Se prohíbe introducir Redis/Kafka/SQS como requisito del núcleo sin una decisión ADR nueva que justifique el costo operativo.

## 5. Integraciones centralizadas

- Un `IntegrationRegistry` expone capacidades tipadas: `sendText`, `sendFile`, `listCalendarEvents`, `createBookingEvent`, `publishReviewReply`, `listMarketplaceMessages`, `fetchCampaignInsights`, `chatJson`.
- Cada adaptador implementa: validación de URL/allowlist, cifrado AES-256-GCM de credenciales por organización, verificación de firma, timeout, reintentos, redacción de errores y emisión de diagnósticos.
- Se elimina la duplicación actual de firma y envío repartida entre `inbox/send.ts`, `zernio/index.ts`, `waha/client.ts` y los módulos de cada canal. El dispatcher de `inbox/send` queda como fachada de dominio, no como conductor de todos los proveedores.
- El LLM es un adaptador más del registro (`chatJson` ya es la frontera única), con modelo/token por organización o entorno y respuestas validadas por Zod. Ningún prompt contiene secretos.

## 6. Herramientas de IA autorizadas

- Registro `AgentTools` con: nombre, descripción, esquema Zod, `scope` requerido, dominio dueño, ejecutor y política de degradación.
- Permisos compuestos por rol de organización + bandera de despliegue + flag de conversación (`ai_enabled`, `handoff_at`). Una herramienta sin scope o sin dominio dueño no se registra.
- Toda invocación se escribe en auditoría con `organizationId`, conversación, correlation ID, herramienta, resultado y motivo de rechazo. El MCP ya audita acciones; se extiende el mismo patrón al agente in-process.
- El Laboratorio confirma su naturaleza sintética: clientes guionados, teléfonos de prueba, sender que lanza excepción y proveedor LLM opcional. Nunca reutiliza credenciales de producción.
- El Copiloto sigue siendo solo lectura: sus fuentes de datos se declaran por organización y no pueden invocar herramientas de mutación.

## 7. Migración incremental

| Fase | Objetivo | Cómo se verifica |
|---|---|---|
| 0 | Contratos y reglas de arquitectura documentadas (este documento) | código parcial: kernel, contexto, permisos y specs `025`–`028`; ADR/progress/roadmap actualizados |
| 1 | Romper imports cruzados y mover DTO/shared kernel | test de arquitectura + gates actuales |
| 2 | Unificar contrato de eventos y observabilidad | E2E con reintento y doble organización |
| 3 | Centralizar adaptadores y credenciales | prueba por proveedor con firma y fallo simulado |
| 4 | Registro de herramientas IA y auditoría | laboratorio + MCP + agente con scopes |
| 5 | Endurecer BD (tenant, constraints, índices) | migración revisada + `db:guard` + prueba multi-tenant |

Cada fase se implementa en su propia especificación SDD (`specs/NNN-*`), con `tasks.md` como estado durable, y se cierra con gates + self-test de comportamiento en vivo según `docs/sdd-workflow.md`. Los spec escritos a posteriori se marcan como documentación de lo ya implementado, no como diseño previo. No se introduce una rama paralela de arquitectura: el código viaja en `main` detrás de banderas cuando hace falta, como en ADR-001/ADR-002.

## 8. Definición de hecho para la arquitectura objetivo

Una frontera se considera migrada solo si:
1. Existe un contrato público con esquema Zod y un propietario de dominio documentado.
2. No quedan imports cruzados prohibidos (test de arquitectura en CI).
3. Las escrituras de ese dominio son locales a sus tablas y validan tenant en cada referencia.
4. Los efectos externos se encolan y son idempotentes; hay prueba del camino infeliz.
5. La observabilidad (correlation ID, diagnóstico, métrica) está disponible sin leer logs sensibles.
6. Pasan `db:guard`, typecheck, lint, tests, build y el E2E con mocks; se verifica en vivo antes de declarar "Hecho".

## 9. Documentos relacionados

- Estado actual: `docs/architecture/CURRENT_STATE.md`.
- Dependencias: `docs/architecture/MODULE_DEPENDENCIES.md`.
- Datos: `docs/architecture/DATABASE_SCHEMA.md`.
- Decisiones: `docs/architecture/DECISIONS.md`.
- Priorización: `docs/ROADMAP.md`, `docs/PROGRESS.md`, `docs/TECHNICAL_DEBT.md`.
- ADRs históricos vigentes: `docs/adr-001-canales-opcionales.md`, `docs/adr-002-conectores-de-agenda.md`.
