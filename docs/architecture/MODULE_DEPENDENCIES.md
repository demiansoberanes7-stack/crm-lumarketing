# Mapa de módulos y dependencias internas

> **Alcance:** inspección estática del checkout `feat/crm-roadmap`, commit `f6a87c9` (15 dic 2026). Se siguieron los imports de rutas, UI, servicios y workers de los módulos solicitados. No se ejecutó un analizador automatizado de dependencias ni se modificó la lógica empresarial. Los hallazgos señalan dependencias visibles en código; un ciclo de imports no implica por sí solo que se haya observado un fallo en runtime.

## Cómo leer el mapa

- **UI** = páginas/componentes de `src/app/(app)` y `src/components`.
- **API** = Route Handlers Next en `src/app/api`.
- **Dominio** = servicios y workers de `src/server`.
- **Persistencia** = esquema común `src/lib/db/schema.ts` y PostgreSQL; no se muestra como un edge entre cada módulo para mantener legible el diagrama.
- Las flechas representan llamadas/imports observados en código, no solo asociaciones de datos. El diagrama agrupa archivos por responsabilidad y no pretende ser un inventario exhaustivo de cada import.

## Mapa Mermaid

```mermaid
flowchart LR
  subgraph UI[UI Next.js / React]
    ContactsUI[Contactos]
    InboxUI[Inbox y conversaciones]
    PipelineUI[Pipeline / leads]
    SalesUI[Comercial / cotizaciones]
    AppointmentsUI[Citas / calendario]
    AdsUI[Publicidad / analytics]
    IntelUI[Inteligencia]
    ProjectsUI[Proyectos / tareas]
    PropertiesUI[Catálogo / propiedades]
    SettingsUI[Ajustes / conexiones]
  end

  subgraph API[Route Handlers]
    ContactsAPI[/api/contacts/]
    InboxAPI["/api/conversations/*"]
    EventsAPI["/api/events/"]
    WebhookAPI["/api/webhooks/*"]
    ConnectAPI["/api/connect/v1/*"]
    MCPAPI["/mcp"]
    PipelineAPI["/api/pipeline/*, /api/pipelines"]
    QuotesAPI["/api/quotes/*"]
    CommercialAPI["/api/commercial"]
    AppointmentsAPI["/api/bookings/*, /api/calendar/*"]
    AdsAPI["/api/ads/*, /api/analytics/*, /api/google-ads/*"]
    IntelAPI["/api/intel/*"]
    ProjectsAPI["/api/projects/*, /api/calendar/tasks"]
    PropertiesAPI["/api/catalog/*, /api/branches/*, /api/ofertas/*, /api/rentas/*"]
    ConnectorsAPI["/api/settings/*, /api/integrations/*"]
  end

  subgraph Domain[Servicios de dominio]
    ContactSvc[contacts.ts + inbox/identity]
    Ingest[inbox/ingest + lead-activity]
    Send[inbox/send: dispatcher multicanal]
    LeadSvc[leads/* + pipelines.ts]
    Attribution[attribution/*]
    Agent[ai/queue + ai/pipeline + actions]
    QuoteSvc[quotes/service]
    CommercialSvc[commercial/query + metrics/compute]
    ProjectSvc[projects/* + service-orders]
    CatalogSvc[catalog/* + offers/rentas]
    AgendaSvc[agenda/*]
    AdsSvc[ads/* + analytics]
    IntelSvc[intel/*]
    Automation[automation-events + automation-queue]
    Webhooks[webhooks/*]
    ConnectSvc[connect/*]
    MCPActions[mcp/actions/*]
    CredentialStores[credentials / integrations]
  end

  subgraph Storage[Estado local]
    PG[(PostgreSQL / Drizzle)]
    Media[(MEDIA_DIR)]
    EventBus[SSE bus en proceso]
  end

  subgraph External[Proveedores / receptores]
    Channels[Meta / WAHA / Zernio / ML / Email]
    ProviderWebhooks[Callbacks de proveedores]
    WordPress[Plugin Lumark Connect]
    MCPClient[Cliente MCP externo]
    Calendar[Google Calendar / Zoom]
    AdsProviders[Meta Ads / GA4 / Google Ads]
    IntelProviders[YouTube / SerpApi / Apify / DENUE / Trends]
    LLM[Proveedor LLM]
    ClientHooks[Webhooks de clientes]
  end

  ContactsUI --> ContactsAPI --> ContactSvc
  InboxUI --> InboxAPI
  InboxAPI --> Send
  InboxUI --> EventsAPI --> EventBus
  ProviderWebhooks --> WebhookAPI --> Ingest
  MCPClient --> MCPAPI --> MCPActions
  MCPActions --> ContactSvc
  MCPActions --> Send
  MCPActions --> LeadSvc
  MCPActions --> QuoteSvc
  MCPActions --> CatalogSvc
  Ingest --> ContactSvc
  Ingest --> LeadSvc
  Ingest --> Attribution
  Ingest --> Agent
  Ingest --> Automation
  Agent --> Send
  Agent --> QuoteSvc
  Agent --> CatalogSvc
  Agent --> AgendaSvc
  PipelineUI --> PipelineAPI --> LeadSvc
  ContactSvc --> LeadSvc
  SalesUI --> QuotesAPI --> QuoteSvc
  SalesUI --> CommercialAPI --> CommercialSvc
  QuoteSvc --> CatalogSvc
  QuoteSvc --> ProjectSvc
  QuoteSvc --> AgendaSvc
  AppointmentsUI --> AppointmentsAPI --> AgendaSvc
  AgendaSvc --> LeadSvc
  ProjectsUI --> ProjectsAPI --> ProjectSvc
  ProjectSvc --> AgendaSvc
  PropertiesUI --> PropertiesAPI --> CatalogSvc
  AdsUI --> AdsAPI --> AdsSvc
  IntelUI --> IntelAPI --> IntelSvc
  SettingsUI --> ConnectorsAPI --> CredentialStores
  WordPress --> ConnectAPI --> ConnectSvc
  ConnectSvc --> CatalogSvc

  ContactSvc --> PG
  Ingest --> PG
  LeadSvc --> PG
  Attribution --> PG
  Agent --> PG
  QuoteSvc --> PG
  CommercialSvc --> PG
  ProjectSvc --> PG
  CatalogSvc --> PG
  AgendaSvc --> PG
  AdsSvc --> PG
  IntelSvc --> PG
  Automation --> PG
  CredentialStores --> PG
  ConnectSvc --> PG
  Webhooks --> PG
  CatalogSvc --> Media
  Ingest --> EventBus
  Send --> EventBus
  Send --> Channels
  Ingest --> Channels
  Ingest --> Webhooks
  LeadSvc --> Webhooks
  QuoteSvc --> Webhooks
  ProjectSvc --> Webhooks
  EventBus -->|SSE| InboxUI
  AgendaSvc --> Calendar
  AdsSvc --> AdsProviders
  IntelSvc --> IntelProviders
  Agent --> LLM
  Webhooks --> ClientHooks
```

> Nota: contactos, eventos y lecturas de datos a menudo se realizan directamente desde servicios de servidor; el diagrama usa API como puerta de entrada para la UI, no como proxy obligatorio para todos los componentes Server-Side.

## Módulos y archivos que participan

| Dominio | UI principal | API / entrada | Servicios y dependencias de dominio |
|---|---|---|---|
| **Contactos** | `src/components/contacts/contacts-client.tsx`, `new-contact-dialog.tsx`, `ficha-panel.tsx` | `src/app/api/contacts/{route.ts,[id]/route.ts,import/route.ts,export/route.ts}` | `src/server/contacts.ts` sigue siendo CRUD/serialización y adaptador temporal; las lecturas y reglas ya viven en `src/modules/contacts/**` (`specs/028`, en curso); identidad inbound la resuelve `src/server/inbox/identity.ts`; contactos se conectan a leads por `src/server/inbox/lead-activity.ts` y `src/server/leads/contact-pipeline.ts`; ficha también usa `src/server/bot/ficha.ts`. |
| **Conversaciones / mensajería** | `src/components/inbox/{inbox-client,unified-inbox,conversation-list,message-thread,composer,contact-panel}.tsx` | `src/app/api/conversations/`, `messages/`, `events/`, callbacks `src/app/api/webhooks/*` | Ingesta canónica: `src/server/inbox/{ingest,identity,status,queries,webhook}.ts`; envío central: `src/server/inbox/send.ts`; media: `src/server/whatsapp/media.ts`; rutas por plataforma en `src/server/{whatsapp,waha,zernio,instagram,messenger,tiktok,comments,mercado-libre,webchat}/`. Emite SSE y webhooks, puede crear lead/atribución y disparar IA. |
| **Ventas / pipeline** | `src/components/pipeline/*`, `src/components/commercial/*`, `src/components/quotes/*`, `src/components/offers/*` | `src/app/api/pipeline/`, `/api/pipelines/`, `/api/commercial/`, `/api/quotes/`, `/api/ofertas/` | `src/server/leads/{service,pipeline,stage-history,contact-pipeline}.ts`, `src/server/pipelines.ts`, `src/server/quotes/service.ts`, `src/server/offers/`, `src/server/commercial/query.ts`, `src/server/metrics/compute.ts`. Pipeline de leads tiene registro de cambio de etapa, eventos, webhooks y automatizaciones. Cotizaciones consultan catálogo y pueden enviar, crear proyecto/orden y cargo financiero. |
| **Citas** | `src/components/bookings/bookings-client.tsx`, `src/components/agenda/*`, `src/components/settings/personal-calendar.tsx` | `src/app/api/bookings/`, `/api/calendar/`, OAuth y callbacks Google | `src/server/agenda/{service,availability,agent,offers,bookings-sync,google-events-import,tasks-sync,poller}.ts`; conectores en `agenda/connectors/{google,zoom,enlace-fijo}.ts`. También es invocado por IA y por proyectos para sincronizar tareas/eventos; mover un lead puede usar `leads/stage-history`. |
| **Publicidad / atribución** | `src/components/settings/{ads,marketing}-client.tsx`, `src/components/analytics/*` | `src/app/api/ads/`, `/api/google-ads/`, `/api/analytics/` | `src/server/ads/{meta-insights,sync,poller,query}.ts`, `src/server/attribution/{store,touch,conversions,settings}.ts`, `src/server/analytics/ga4.ts`, `src/server/metrics/{compute,catalog}.ts`, `src/server/commercial/query.ts`. Atribución se engancha con ingestión y cambios de etapa. |
| **Inteligencia** | `src/components/inteligencia/*`, `src/components/settings/intel-client.tsx` | `src/app/api/intel/` | `src/server/intel/{service,jobs,trending,keyword,content,credentials,geo}.ts` y `src/server/intel/sources/*` (YouTube, DENUE, SerpApi, Apify, Google Trends). Usa credenciales cifradas y está condicionado por `INTEL`. |
| **Inteligencia artificial** | `src/components/agent/*`, `copilot/*`, `lab/*`, ajustes del agente/copiloto | `src/app/api/agent/`, `copilot/`, `lab/`, `bot/` | `src/server/ai/{pipeline,queue,trigger,actions,prompts,inventory,credentials,transcribe,channel-policy,handoff}.ts`, `src/lib/ai/index.ts`. Llama a inbox/send, catálogo, pipeline/lead, agenda, cotizaciones y LLM externo. Lab comparte pipeline real con cliente de prueba guionado. |
| **Proyectos** | `src/components/projects/*`, `src/components/tasks/*`, `src/components/expedientes/*` | `src/app/api/projects/*`, `src/app/api/projects/[id]/tasks/*`, `src/app/api/calendar/tasks/`, `src/app/api/service-orders/`, `src/app/api/expedientes/` | `src/server/projects/{service,tasks,steps,items,quotes,from-quote,templates,members}.ts`, `src/server/tasks/`, `src/server/service-orders/`, `src/server/expedientes/`. La aceptación de una cotización conduce a `projects/from-quote.ts`; tareas se conectan a agenda/calendar. |
| **Propiedades / inventario** | `src/components/catalog/*`, `src/components/branches/*`, `src/components/finance/{rentas-client,rentas-y-balance-client}.tsx`, ajustes de inventario | `src/app/api/catalog/`, `/api/branches/`, `/api/rentas/`, `/api/ofertas/`, API Connect inventory | `src/server/catalog/{service,images,costs,ficha-schema}.ts`, `src/server/offers/`, `src/server/rentas/`, `src/server/connect/inventory.ts`. Catálogo es fuente para envío de fichas/cotizaciones; su dispatcher de envío entra a inbox/send. |
| **Integraciones / automatización** | `src/components/settings/*`, `automations/*`, `broadcasts/*` | `/api/settings/*`, `/api/integrations/*`, `/api/automations/*`, `/api/broadcasts/*`, `/api/connect/v1/*` | `src/server/integrations.ts` cifra algunas credenciales genéricas; existen almacenes especializados por proveedor; `src/server/automation-{events,queue,rules}.ts`, `automation-flows/service.ts`, `broadcast-queue.ts`, `webhooks/*`, `mcp/*`. Orquestan mutaciones en contactos, pipeline, catálogo, inbox y proveedores. |

### Flujo de dependencias destacado

```mermaid
flowchart TD
  Inbound[Webhook / mensaje entrante] --> Ingest[inbox/ingest]
  Ingest --> Identity[inbox/identity]
  Identity --> Contact[Contacto]
  Ingest --> LeadActivity[inbox/lead-activity]
  LeadActivity --> LeadHistory[leads/stage-history]
  LeadHistory --> Attribution[attribution/conversions]
  LeadHistory -.->|import dinámico| AutoEvents[automation-events]
  Ingest --> AiTrigger[ai/trigger]
  Send -.->|serializeMessage import| Ingest
  AiTrigger --> AiQueue[ai/queue PostgreSQL]
  AiQueue --> AiPipeline[ai/pipeline]
  AiPipeline --> AiActions[ai/actions]
  AiPipeline --> Send[inbox/send]
  AiPipeline --> Catalog[catalog]
  AiPipeline --> Agenda[agenda/agent]
  AiPipeline -.->|import dinámico| Quotes[quotes/service]
  Quotes --> FromQuote[projects/from-quote]
  FromQuote --> Projects[projects/service]
  Quotes --> Finance[finances/service]
  Quotes --> Send
  Projects --> TaskSync[agenda/tasks-sync]
  AutomationEvents -->|enqueueFollowUp| AutoQueue[automation-queue]
  AutoQueue --> Send
  AutoQueue -.->|import dinámico| AutomationEvents
```

## Ciclos de import y responsabilidades compartidas

### Ciclos detectados por imports en los dominios revisados

1. **Ciclo estático entre envío e ingesta, extendido por la cola IA:** `src/server/inbox/send.ts` importa `serializeMessage` desde `inbox/ingest.ts`; `ingest.ts` importa `ai/trigger.ts` → `ai/queue.ts` → `ai/pipeline.ts`, que importa `inbox/send.ts`. La función compartida `serializeMessage` es una dependencia de presentación/DTO que provoca que un módulo de salida dependa del módulo de entrada completo. Es un ciclo verificable por imports, aunque no se afirma que cause un fallo observado.
2. **Automatizaciones, ciclo mixto estático/dinámico:** `automation-events.ts` importa `enqueueFollowUp` desde `automation-queue.ts`; la cola importa dinámicamente `automation-events` para `scanInactivity` y `onFollowUpSent`. El propio código justifica el import dinámico para evitar el ciclo estático. `inbox/lead-activity.ts` y `leads/stage-history.ts` también importan dinámicamente los eventos de automatización tras cambios de dominio.

No se encontró un ciclo directo entre `quotes/service.ts` y `projects/from-quote.ts`: la cotización llama la conversión y esta usa `projects/service.ts` para generar código. El flujo tiene acoplamiento entre dominios, pero la dirección de import es unidireccional en ese tramo.

### Duplicaciones o fronteras con riesgo de divergencia

- **Dos representaciones del dashboard:** `src/server/dashboard/query.ts` arma el resultado operativo con un CTE SQL; `src/server/dashboard/metrics.ts::buildDashboard()` calcula el mismo contrato a partir de colecciones en memoria. `scripts/critical-audit-db.ts` compara ambos como oráculo, lo que es útil para verificación, pero significa que las fórmulas se mantienen en dos implementaciones.
- **Métricas comerciales en paralelo:** `/api/dashboard` usa `dashboard/query.ts`; `/api/commercial` usa `server/commercial/query.ts` + `server/metrics/compute.ts`. `dashboardRange()` se comparte, pero la agregación/formulación por endpoint tiene caminos distintos; cambios de definiciones de KPI pueden divergir.
- **Helper de rango en un módulo de dashboard:** `server/analytics/ga4.ts` y `server/commercial/query.ts` importan `dashboardRange()` desde `server/dashboard/metrics.ts`. Es reutilización real, pero deja un módulo de analítica/comercial acoplado al archivo que también contiene el builder de KPIs del dashboard.
- **Dos módulos llamados pipeline:** `src/server/pipelines.ts` gestiona definiciones/visibilidad de pipelines y `src/server/leads/pipeline.ts` gestiona pipelines de sistema, etapas y resolución de un lead. Son responsabilidades distintas, no duplicación exacta; las rutas de pipeline importan ambos y el límite semántico no es obvio por el nombre.
- **Contacto y canal de conversación comparten el agregado de identidad:** el CRUD normal reside en `src/server/contacts.ts`, pero `inbox/identity.ts` resuelve/crea contactos por identidades externas y canales. Es una separación razonable entre CRUD e ingesta, aunque varios proveedores dependen de `inbox/identity.ts` para crear contactos y conversaciones.

## Acoplamiento, complejidad y puntos de concentración

Los tamaños son líneas del snapshot auditado; sirven como señal de revisión y no son por sí solos un defecto.

| Archivo | LOC aprox. | Concentración / acoplamiento visible |
|---|---:|---|
| `src/server/inbox/send.ts` | 1,756 | Dispatcher multicanal: credenciales y payloads de Meta/WAHA/Zernio/IG/Messenger/TikTok/Google Business/Mercado Libre, media, persistencia, SSE, webhooks y reglas de ventana. Alto fan-in desde IA, MCP, automatizaciones, campañas, contactos y catálogo; participa en el ciclo de import documentado arriba. |
| `src/server/ai/pipeline.ts` | 1,057 | Orquesta contexto/prompt, acciones, envío, medios, agenda, catálogo, leads y cotizaciones. Funciona como coordinador central, pero concentra muchas dependencias de dominio. |
| `src/server/quotes/service.ts` | 1,024 | CRUD/transiciones, partidas e imágenes, envío por canales/correo, webhook, PDF y conversión transaccional a proyecto/orden/cargo; es un punto de convergencia comercial. |
| `src/components/catalog/catalog-client.tsx` | 1,622 | Un componente client-side abarca listado, filtrado, estados, permisos, formulario multipaso, fotos, importación y selector de inventario. Alto número de responsabilidades de UI en un archivo. |
| `src/components/pipeline/pipeline-client.tsx` | 1,179 | Estado de tablero, búsqueda/filtrado y operaciones de leads/etapas en un componente principal de UI. |
| `src/components/contacts/contacts-client.tsx` | 1,090 | Listado, filtros y varias acciones/drawers/formularios del contacto en un solo cliente. |
| `src/server/inbox/ingest.ts` | 803 | Normaliza varios eventos/media, persiste mensajes, identidad/atribución/actividad, efectos de canal y disparo de IA; es una frontera central de entrada. |
| `src/lib/db/schema.ts` | 4,154 | Modelo Drizzle compartido por todos los dominios; centralización coherente, pero es el punto de mayor acoplamiento estructural y de cambios concurrentes. |

### Acoplamientos transversales que condicionan cambios

- `inbox/send.ts` es la frontera de salida compartida; un cambio de canal impacta inbox, agente, MCP, broadcasts, automatizaciones, catálogo y comandos del inicio.
- `inbox/ingest.ts` es la frontera de entrada de varios adaptadores; de ella dependen identidad de contacto, leads/actividad, atribución y turno IA. Los sincronizadores de comentarios, Google Business y Mercado Libre reutilizan identidad/ingesta del inbox.
- `ai/pipeline.ts` cruza inbox, catálogo, pipeline, citas y cotizador. Sus reglas de acción no son una capa aislada de IA: forman parte del workflow del CRM.
- `quotes/service.ts` escribe proyecto/orden/cargo a partir de una transacción; la generación de tareas posteriormente sincroniza calendario. Cambios de cotizador pueden afectar inventario, proyectos, finanzas y citas.
- `agenda/service.ts` usa historial de etapas de leads, mientras proyectos y tareas llaman `agenda/tasks-sync.ts`; agenda no es solo una pantalla/calendario independiente.
- `automation-flows/service.ts`, MCP e inicio funcionan como fachadas de comandos que llaman directamente a servicios de dominios distintos. La autorización/tenant de esas fachadas es parte del límite, no una simple UI.
- `server/pipelines.ts` + `server/leads/pipeline.ts` + `server/leads/pipeline-schema.ts` comparten las tablas de pipeline y la misma superficie API; la separación entre definición, etapas y schema depende de convención/imports.

## Interpretación y límites

Este mapa documenta la topología estática principal y puntos de riesgo. No mide el grafo completo por todos los imports transitivos, no valida rutas en ejecución, no prueba servicios externos y no diagnostica rendimiento. No se modificó lógica empresarial durante esta inspección.
