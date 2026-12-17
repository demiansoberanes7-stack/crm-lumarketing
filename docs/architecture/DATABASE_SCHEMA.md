# Auditoría de esquema y relaciones de datos

> **Alcance original:** inspección estática del checkout `feat/crm-roadmap`, commit `f6a87c9` (15 dic 2026). Se revisaron `src/lib/db/schema.ts`, `drizzle/meta/_journal.json`, migraciones SQL seleccionadas, guardias y consultas de acceso. No se conectó a PostgreSQL, no se leyeron ni modificaron registros, y no se ejecutaron migraciones.
> **Actualización 2026-12-15:** el repositorio añadió `businessAuditLog` y la migración `0134_business_audit_log.sql`; `db:guard` pasa, pero la migración no se aplicó a una BD real en esta sesión.

## Resumen del modelo

- PostgreSQL con Drizzle ORM (`drizzle-orm/postgres-js`); el esquema de TypeScript se concentra en `src/lib/db/schema.ts` (4.154 líneas en la auditoría; después se añadieron `businessAuditLog` y el CHECK de `catalog_product`). Migraciones SQL acumuladas en `drizzle/`; la auditoría observó `0133_company_debt_payment_schedule_snapshot` y el trabajo posterior añadió `0134_business_audit_log.sql` y `0135_catalog_product_estado_borrador.sql`.
- La mayoría de las entidades de negocio usan `id varchar(255)` como PK y `organization_id` requerido con FK a `organization(id)`. Los IDs los genera la app con prefijos, no con secuencias de Postgres.
- Excepciones de PK: `whatsapp_zernio.organization_id` y `copilot_settings.organization_id` son PK/FK de tablas 1:1 por organización; `rate_limit_bucket.key` es PK global. Auth/MCP tienen tablas globales o con usuario/org según su función.
- El importe monetario suele guardarse como enteros en centavos (`integer` y algunos `bigint`); recetas de catálogo usan `numeric(14,4)` para cantidades. No se detectaron `pgEnum`: los estados/tipos son en general `varchar` y sus valores se validan en aplicación; hay algunos `CHECK` explícitos.
- `scripts/check-migrations.mjs` valida manifiesto, archivos, orden y hashes antes del deploy. Es una guardia del journal, no una inspección del catálogo vivo de PostgreSQL ni una comparación completa de cada tabla contra Drizzle.

## Entidades principales

| Área | Entidades/relaciones importantes | Claves y reglas declaradas |
|---|---|---|
| Identidad / tenancy | `organization`, `user`, `member`, `invitation`, `session`, `account`, `verification` | PK por `id`; `user.email`, `session.token` y `organization.slug` únicos; `member` tiene FKs a organización y usuario, pero no se ve unique `(organization_id,user_id)` en el modelo/migraciones inspeccionados. `session.active_organization_id` no es FK. |
| Contactos y comunicación | `contact`, `contact_assignment_history`, `contact_consent_event`, `conversation`, `message`, `media_asset`, `contact_note`, `contact_note_attachment` | Identidad única por `(organization_id,channel,wa_identity)`; conversación no-test tiene unique parcial `(organization_id,contact_id)`; mensaje referencia conversación y media opcional; adjuntos/notas tienen FKs y cascadas. `wa_message_id` está marcado unique global, no por tenant/proveedor. |
| Pipeline | `pipeline`, `pipeline_stage`, `lead`, `lead_stage_event`, `qualification_criteria`, `loss_reason` | Pipeline: unique `(org,key)`; etapa tiene `organization_id`, `pipeline` como texto y posición, pero no FK a `pipeline`; lead referencia contacto y etapa; eventos guardan lead, contacto y etapas. Se permiten varios leads por contacto. |
| Citas | `booking`, `offered_slot`, `calendar_settings`, `google_credentials`, `google_oauth_state`, `zoom_credentials` | Booking puede referenciar contacto, proyecto, conversación, lead y usuario; tiene índices por organización/fecha/estado/usuario. Unique parcial impide dos citas reales `agendada` de la misma organización en el mismo instante. Configuración y credenciales Google tienen unique `(organization,user)` con `NULLS NOT DISTINCT`. |
| Cotizador / proyectos | `quote`, `quote_item`, `quote_event`, `project_quote`, `project`, `project_template`, `project_stage`, `project_step`, `project_task`, `project_item`, `service_order`, `service_order_event` | Folio quote unique por organización; partidas y eventos cuelgan de quote; `project_quote` permite varias cotizaciones por proyecto y una sola vinculación por quote/org; service order unique por folio y quote/org. `project.project_type` y `project_task.step_key` son strings, no FKs a template/step. |
| Catálogo / propiedades | `catalog_product`, `product_image`, `product_cost_line`, `branch`, `branch_inventory`, `property_offer`, `property_offer_event`, `rental_contract` | Producto pertenece a organización; fotos, recetas, inventario por sucursal y ofertas tienen FKs. Como máximo una imagen principal por producto (índice parcial). `branch_inventory` unique `(branch_id,product_id)`. Renta puede referenciar inmueble/contacto y genera cargos asociados. |
| Finanzas | `charge`, `payment`, `expense`, `financial_goal`, `company_debt`, `company_debt_payment` | Cargo puede vincular quote/renta/contacto; unique `(org,quote_id)` para cargo cotizado; pagos cuelgan opcionalmente de cargo/contacto. Deuda y pagos tienen checks de montos; pago de deuda unique por `(org,request_id)`. |
| Comercial / marketing | `acquisition_channel`, `campaign`, `ad_set`, `ad_creative`, `campaign_insight`, `attribution_event`, `activity_event`, `google_ads_metric`, `experiment`, `experiment_variant`, `experiment_observation` | Claves externas de campaña tienen unique parcial; eventos de atribución enlazan contacto, conversación, canal, campaña/oferta/creativo; first-touch unique parcial por org/contacto. `campaign_insight` y `google_ads_metric` guardan identificadores externos como texto, sin FK a `campaign`. |
| Integraciones / operación | `integration`, credenciales por proveedor, `email_account`, `email_message`, `inbound_webhook_event`, `outbound_webhook`, `outbound_delivery`, `agent_turn`, `automation_execution`, `broadcast_campaign`, `broadcast_recipient`, `connect_*`, `data_cleanup_backup`, tablas `intel_*`, auditorías, `business_audit_log` | Índices únicos parciales y de idempotencia para varias colas/proveedores; credenciales cifradas por organización; `business_audit_log` registra eventos de negocio con metadatos saneados (`specs/027`); algunos registros son globales (p. ej. cliente OAuth MCP o rate limit) y no llevan `organization_id`. |

## Diagrama ER de relaciones declaradas

El diagrama es selectivo para mantener legibilidad: cada relación dibujada corresponde a una FK observada en Drizzle, no a una asociación inferida. **No** se dibujan asociaciones que solo comparten un string, JSON, ID externo o convención de aplicación; los campos `organization_id FK` indican la relación tenant aunque no se haya repetido cada arco desde `organization`.

```mermaid
erDiagram
  organization {
    varchar id PK
    varchar slug UK
  }
  user {
    varchar id PK
    varchar email UK
  }
  member {
    varchar id PK
    varchar organization_id FK
    varchar user_id FK
    varchar role
  }
  session {
    varchar id PK
    varchar user_id FK
    varchar active_organization_id
    varchar token UK
  }
  account {
    varchar id PK
    varchar user_id FK
    varchar provider_id
    varchar account_id
  }
  invitation {
    varchar id PK
    varchar organization_id FK
    varchar inviter_id FK
  }
  contact {
    varchar id PK
    varchar organization_id FK
    varchar channel
    varchar wa_identity
    varchar acquisition_channel_id FK
  }
  pipeline {
    varchar id PK
    varchar organization_id FK
    varchar key
  }
  pipeline_stage {
    varchar id PK
    varchar organization_id FK
    varchar pipeline
    int position
  }
  project_stage {
    varchar id PK
    varchar organization_id FK
    int position
  }
  lead {
    varchar id PK
    varchar organization_id FK
    varchar contact_id FK
    varchar stage_id FK
    boolean is_primary
  }
  lead_stage_event {
    varchar id PK
    varchar organization_id FK
    varchar lead_id FK
    varchar contact_id FK
    varchar from_stage_id FK
    varchar to_stage_id FK
  }
  conversation {
    varchar id PK
    varchar organization_id FK
    varchar contact_id FK
    boolean is_test
    varchar channel
  }
  message {
    varchar id PK
    varchar organization_id FK
    varchar conversation_id FK
    varchar media_asset_id FK
    varchar wa_message_id UK
  }
  media_asset {
    varchar id PK
    varchar organization_id FK
    varchar storage_path
  }
  agent_turn {
    varchar id PK
    varchar organization_id FK
    varchar conversation_id FK
    varchar source_message_id FK
  }
  booking {
    varchar id PK
    varchar organization_id FK
    varchar contact_id FK
    varchar project_id FK
    varchar conversation_id FK
    varchar lead_id FK
    varchar user_id FK
  }
  catalog_product {
    varchar id PK
    varchar organization_id FK
    varchar tipo
    integer price
    integer stock
  }
  product_image {
    varchar id PK
    varchar organization_id FK
    varchar product_id FK
    boolean is_primary
  }
  branch {
    varchar id PK
    varchar organization_id FK
  }
  branch_inventory {
    varchar id PK
    varchar organization_id FK
    varchar branch_id FK
    varchar product_id FK
    integer quantity
  }
  quote {
    varchar id PK
    varchar organization_id FK
    varchar contact_id FK
    varchar quote_number
    varchar status
    integer total
  }
  quote_item {
    varchar id PK
    varchar organization_id FK
    varchar quote_id FK
    varchar product_id FK
    integer quantity
    integer unit_price
  }
  quote_event {
    varchar id PK
    varchar organization_id FK
    varchar quote_id FK
  }
  project {
    varchar id PK
    varchar organization_id FK
    varchar contact_id FK
    varchar stage_id FK
    varchar project_type
  }
  project_quote {
    varchar id PK
    varchar organization_id FK
    varchar project_id FK
    varchar quote_id FK
  }
  project_step {
    varchar id PK
    varchar organization_id FK
    varchar project_id FK
    varchar step_key
  }
  project_task {
    varchar id PK
    varchar organization_id FK
    varchar project_id FK
    varchar step_key
    varchar assignee_id FK
  }
  project_item {
    varchar id PK
    varchar organization_id FK
    varchar project_id FK
    varchar product_id FK
    integer unit_price
  }
  service_order {
    varchar id PK
    varchar organization_id FK
    varchar project_id FK
    varchar quote_id FK
    varchar contact_id FK
  }
  service_order_event {
    varchar id PK
    varchar organization_id FK
    varchar service_order_id FK
  }
  rental_contract {
    varchar id PK
    varchar organization_id FK
    varchar inventory_id FK
    varchar contact_id FK
    integer monthly_rent
  }
  charge {
    varchar id PK
    varchar organization_id FK
    varchar quote_id FK
    varchar rental_contract_id FK
    varchar contact_id FK
    integer total_amount
    integer paid_amount
  }
  payment {
    varchar id PK
    varchar organization_id FK
    varchar charge_id FK
    varchar contact_id FK
    integer monto
  }
  expense {
    varchar id PK
    varchar organization_id FK
    integer monto
  }
  company_debt {
    varchar id PK
    varchar organization_id FK
    integer original_amount
    integer remaining_amount
  }
  company_debt_payment {
    varchar id PK
    varchar organization_id FK
    varchar debt_id FK
    varchar expense_id FK
    varchar request_id
  }
  campaign {
    varchar id PK
    varchar organization_id FK
    varchar platform
    varchar external_id
  }
  ad_set {
    varchar id PK
    varchar organization_id FK
    varchar campaign_id FK
  }
  ad_creative {
    varchar id PK
    varchar organization_id FK
    varchar ad_set_id FK
    varchar campaign_id FK
  }
  attribution_event {
    varchar id PK
    varchar organization_id FK
    varchar contact_id FK
    varchar conversation_id FK
    varchar channel_id FK
    varchar campaign_id FK
    varchar offer_id FK
    varchar creative_id FK
  }
  acquisition_channel {
    varchar id PK
    varchar organization_id FK
    varchar name
  }
  offer {
    varchar id PK
    varchar organization_id FK
    varchar name
  }
  property_offer {
    varchar id PK
    varchar organization_id FK
    varchar contact_id FK
    varchar property_id FK
  }
  property_offer_event {
    varchar id PK
    varchar organization_id FK
    varchar offer_id FK
  }
  campaign_insight {
    varchar id PK
    varchar organization_id FK
    varchar campaign_external_id
    date date_start
  }
  google_ads_metric {
    varchar id PK
    varchar organization_id FK
    varchar campaign_id
    date date
  }
  email_account {
    varchar id PK
    varchar organization_id FK
  }
  email_message {
    varchar id PK
    varchar organization_id FK
    varchar account_id FK
    varchar contact_id FK
  }
  google_business_location {
    varchar id PK
    varchar organization_id FK
  }
  google_business_review {
    varchar id PK
    varchar organization_id FK
    varchar location_id FK
  }
  supplier {
    varchar id PK
    varchar organization_id FK
  }
  supplier_service {
    varchar id PK
    varchar organization_id FK
    varchar supplier_id FK
  }
  intel_term {
    varchar id PK
    varchar organization_id FK
  }
  intel_snapshot {
    varchar id PK
    varchar organization_id FK
    varchar term_id FK
  }
  intel_video {
    varchar id PK
    varchar organization_id FK
    varchar term_id FK
  }

  organization ||--o{ member : organization_id
  user ||--o{ member : user_id
  user ||--o{ session : user_id
  user ||--o{ account : user_id
  user ||--o{ invitation : inviter_id
  organization ||--o{ invitation : organization_id
  organization ||--o{ contact : organization_id
  organization ||--o{ pipeline : organization_id
  organization ||--o{ pipeline_stage : organization_id
  contact ||--o{ lead : contact_id
  pipeline_stage ||--o{ lead : stage_id
  lead ||--o{ lead_stage_event : lead_id
  contact ||--o{ lead_stage_event : contact_id
  contact ||--o{ conversation : contact_id
  conversation ||--o{ message : conversation_id
  media_asset o|--o{ message : media_asset_id
  conversation ||--o{ agent_turn : conversation_id
  message ||--o| agent_turn : source_message_id
  contact o|--o{ booking : contact_id
  conversation o|--o{ booking : conversation_id
  lead o|--o{ booking : lead_id
  project o|--o{ booking : project_id
  user o|--o{ booking : user_id
  catalog_product ||--o{ product_image : product_id
  branch ||--o{ branch_inventory : branch_id
  catalog_product ||--o{ branch_inventory : product_id
  contact o|--o{ quote : contact_id
  quote ||--o{ quote_item : quote_id
  catalog_product o|--o{ quote_item : product_id
  quote ||--o{ quote_event : quote_id
  contact o|--o{ project : contact_id
  project_stage o|--o{ project : stage_id
  project ||--o{ project_quote : project_id
  quote ||--o| project_quote : quote_id_unique_per_org
  project ||--o{ project_step : project_id
  project o|--o{ project_task : project_id
  user o|--o{ project_task : assignee_id
  project ||--o{ project_item : project_id
  catalog_product o|--o{ project_item : product_id
  project ||--o{ service_order : project_id
  quote o|--o| service_order : quote_id_unique_per_org
  contact o|--o{ service_order : contact_id
  service_order ||--o{ service_order_event : service_order_id
  catalog_product o|--o{ rental_contract : inventory_id
  contact o|--o{ rental_contract : contact_id
  quote o|--o| charge : quote_id_unique_per_org
  rental_contract o|--o{ charge : rental_contract_id
  contact o|--o{ charge : contact_id
  charge o|--o{ payment : charge_id
  contact o|--o{ payment : contact_id
  company_debt ||--o{ company_debt_payment : debt_id
  expense o|--o{ company_debt_payment : expense_id
  campaign ||--o{ ad_set : campaign_id
  campaign o|--o{ ad_creative : campaign_id
  ad_set o|--o{ ad_creative : ad_set_id
  contact o|--o{ attribution_event : contact_id
  conversation o|--o{ attribution_event : conversation_id
  acquisition_channel o|--o{ contact : acquisition_channel_id
  acquisition_channel o|--o{ attribution_event : channel_id
  campaign o|--o{ attribution_event : campaign_id
  offer o|--o{ attribution_event : offer_id
  ad_creative o|--o{ attribution_event : creative_id
  contact ||--o{ property_offer : contact_id
  catalog_product ||--o{ property_offer : property_id
  property_offer ||--o{ property_offer_event : offer_id
  email_account ||--o{ email_message : account_id
  contact o|--o{ email_message : contact_id
  google_business_location ||--o{ google_business_review : location_id
  supplier ||--o{ supplier_service : supplier_id
  intel_term ||--o{ intel_snapshot : term_id
  intel_term ||--o{ intel_video : term_id
```

La ER es un **subconjunto de relaciones físicas declaradas**, no un modelo conceptual completo. `pipeline_stage.pipeline` es un `varchar`, no FK a `pipeline.key`; `project.project_type` no referencia `project_template.key`; `project_task.step_key` no tiene FK a `project_step`; `campaign_insight.campaign_external_id` y `google_ads_metric.campaign_id` son referencias externas de texto, sin FK a `campaign`. Esas líneas no se dibujan como relaciones. También hay entidades de auth, colas, configuración y auditoría fuera del diagrama para conservar legibilidad.

## Claves, relaciones, índices y restricciones

### Claves y acciones referenciales

- Salvo las excepciones indicadas, PK de `varchar(255)` por `id`; el código asigna IDs opacos/prefijados. No es el dato natural ni una secuencia autoincremental.
- Unicidad natural se define con índices `UNIQUE`, con frecuencia incluyendo `organization_id`; índices parciales aplican a filas activas/no archivadas/no nulas. PostgreSQL permite varios `NULL` en índices unique ordinarios; los parciales o `NULLS NOT DISTINCT` se usan donde la app necesita otra semántica.
- Los FKs declaran `CASCADE` para datos estrictamente dependientes (p. ej. mensajes de conversación, quote items/eventos, pasos de proyecto) y `SET NULL` en referencias opcionales/históricas (p. ej. contacto en quote, producto en quote item, asignado que se elimina). `RESTRICT` protege la propiedad mientras exista una `property_offer`.
- Los importes no son `decimal`: se guardan como centavos enteros. Excepción cuantitativa: `product_cost_line.quantity numeric(14,4)`. Conteos de insights grandes usan `bigint` con modo JS number.

### Índices y restricciones representativos

| Entidad | PK / unique / checks relevantes | Índices de acceso relevantes |
|---|---|---|
| `contact` | PK `id`; unique `(org,channel,wa_identity)` | `(org,name)`, `(org,assigned_user_id)`, `(org,wa_user_id)`, parciales por customer/draft. |
| `pipeline` / `pipeline_stage` | `pipeline`: unique `(org,key)`; `pipeline_stage`: no FK a `pipeline`, unique por posición de etapa `(org,position)` no declarado en el modelo, sino index no unique | Etapas `(org,pipeline,position)`; leads `(org,stage,position)` y variante parcial active. |
| `lead` | PK `id`; no unique parcial que limite a un `is_primary=true` por contacto | `lead_contact_idx(contact_id)`, `(org,stage,position)`, parcial de activos. |
| `conversation` / `message` | unique parcial de conversación real `(org,contact)`; `message.wa_message_id` `UNIQUE` global y nullable | Conversación `(org,last_message_at)`; mensajes `(org,conversation,created_at)`. |
| `agent_turn` | unique `(org,source_message_id)`, unique parcial de turno activo `(org,conversation)`; `CHECK` de status | `(status,run_at,locked_until)`. |
| `inbound_webhook_event` | unique `(org,provider,idempotency_key)`; `CHECK` de estado | Due/lease `(status,run_at,locked_until)`; recepción `(org,received_at)`. |
| `booking` | unique parcial `(org,scheduled_at)` para `status='agendada' AND is_test=false` | `(org,scheduled_at)`, `(org,scheduled_at,status)`, `(org,user,scheduled_at)`, status/activity. |
| `quote` / `project_quote` / `charge` | unique quote folio `(org,quote_number)`; quote vinculada una vez `(org,quote_id)`; cargo por quote unique `(org,quote_id)` | Quote por org/contacto; quote items/events y project links indexados por parent. |
| `product_image` / `branch_inventory` | unique parcial de portada por producto; unique `(branch_id,product_id)` | Product images `(product_id,position)`; inventario por org/product/branch. |
| `attribution_event` / `conversion_event` | unique parcial first touch `(org,contact)`; conversion unique `(org,conversation,event_name)` | Organización por fecha/tipo/contacto. |
| `campaign` / `campaign_insight` | campaña unique parcial `(org,platform,external_id)`; insight unique `(org,platform,campaign_external_id,date_start)` | Insights `(org,date_start)`. |
| `company_debt` / `company_debt_payment` | checks de saldo/cantidades; idempotencia unique `(org,request_id)` | Deuda `(org,status/next_payment_date)`; pagos `(org,debt_id)`. |
| `financial_goal` | checks `target>0`, `current>=0`, `current<=target` | Organización y fecha objetivo. |
| `google_ads_metric` | PK `id`; no unique del grano lógico | Índices separados por org, campaign y date. |

Además, colas y credenciales tienen unique keys parciales o por organización; p. ej. integración `(org,provider)`, una fila de configuración de Google/Zoom por cuenta o usuario, `email_message(account_id,message_id)`, `broadcast_recipient(campaign_id,contact_id/email)` y claves de idempotencia de Connect. `status`, `kind`, `channel`, `currency` y otros catálogos son en general `varchar`, no PostgreSQL enums.

## Aislamiento multiempresa

- El patrón predominante es `organization_id NOT NULL` + FK a `organization(id)` + filtro de aplicación `scoped()` (`src/lib/db/tenant.ts`). Varios índices empiezan por `organization_id`, optimizando consultas tenant-scoped.
- No se encontraron sentencias `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY` o equivalentes en las migraciones SQL inspeccionadas: el aislamiento depende de la disciplina de cada handler/servicio/consulta y del helper `scoped()`, no de RLS de PostgreSQL.
- Las FKs entre entidades normalmente apuntan al `id` global del parent y no a una clave compuesta `(organization_id,id)`. La FK asegura que el parent exista, pero **no asegura que parent y child pertenezcan a la misma organización**. Esto importa en tablas con dos referencias, por ejemplo `lead_stage_event(organization_id,lead_id,contact_id)`, `booking`, `branch_inventory`, `project_item` o `property_offer`. La capa de aplicación debe validar tenant para cada una de esas relaciones.
- Excepciones observadas en `schema.ts`: `caltodo_task` y `caltodo_settings` declaran `organization_id` y `user_id` como `NOT NULL` pero sin FKs a `organization`/`user`; `session.active_organization_id` tampoco es FK (la sesión está vinculada al usuario, y el estado de organización activa se resuelve en Better Auth). Las tablas globales —`user`, `mcp_oauth_client`, `rate_limit_bucket`— no son datos tenant y no requieren organization FK.

## Campos repetidos y datos denormalizados

| Campos / tablas | Por qué importa |
|---|---|
| `contact.source`, `medium`, `acquisition_channel_id` y filas `attribution_event` | El contacto mantiene una clasificación resumida y el historial conserva first/last touches/UTMs. Son granularidades distintas, pero pueden divergir si cambia el resumen sin emitir evento. |
| `lead.is_primary` | Permite varias oportunidades por contacto; sin índice unique parcial para el lead principal, la integridad del “principal único” depende del servicio y de concurrencia. |
| `project.status` y `project.estado` | Dos estados separados en la misma entidad (flujo de expediente vs estado operativo). Es intencional en el producto, pero añade riesgo de que consultas/reportes actualicen o filtren solo uno. |
| `quote.subtotal/discount/tax/total` vs `quote_item.quantity × unit_price` | Totales persistidos sirven de snapshot/documento; el esquema no impone que coincidan con la suma de partidas. La consistencia depende de las rutas de escritura transaccionales. |
| `charge.paid_amount` vs suma de `payment.monto` | El saldo se mantiene como resumen además del ledger de pagos; una operación fuera del servicio puede desincronizarlos. No hay constraint agregada para reconciliarlos. |
| `catalog_product.stock` vs `branch_inventory.quantity` | Representan disponibilidad global y existencias por sucursal, respectivamente (distinción anotada en el esquema). No hay regla DB que garantice que el total global sea la suma de sucursales. |
| `email_account.smtp_pass_*` y `imap_pass_*` | Se almacenan dos tripletas ciphertext/IV/tag para el mismo password inicial. Es un diseño por protocolo, pero rotación/edición puede dejar SMTP e IMAP con secretos distintos. |
| `integration.credentials` y `credentials_cipher/iv/tag`; `data_cleanup_backup.records` y `records_ciphertext/iv/tag` | Se conservan columnas JSON en claro por compatibilidad con filas antiguas junto a las columnas cifradas. La ruta de limpieza vuelve a sellar backups legacy al leerlos; la seguridad de datos antiguos depende de haber completado/ejecutado esa conversión. |
| `project_quote(project_id,quote_id)` y `service_order(project_id,quote_id)` | Ambos expresan el vínculo de la misma quote con proyecto y orden. Los FKs garantizan que cada ID exista, pero no que `service_order.project_id` sea el mismo proyecto que su `project_quote`. La transacción de conversión mantiene la regla en la escritura normal; el esquema no la codifica. |
| `ad_attribution` / `attribution_event`; `campaign_insight` / `campaign` | Captura cruda y eventos first/last son modelos distintos; insights guardan `campaign_external_id` y campos snapshot, sin FK a campaña interna. Reconciliación con la campaña local depende de IDs externos. |

## Hallazgos potenciales de integridad, rendimiento y seguridad

Los puntos siguientes son riesgos que se desprenden del esquema/consultas; no son afirmaciones de corrupción o explotación observada.

| Severidad | Hallazgo | Evidencia / posible efecto |
|---|---|---|
| **Alta — aislamiento** | No hay RLS ni FKs compuestas por tenant para asegurar que todas las entidades relacionadas pertenezcan al mismo `organization_id`. | El modelo usa FKs a IDs y `scoped()` en aplicación. Una ruta escritora incorrecta podría enlazar filas existentes de tenants distintos sin violar la FK simple. Revisar escrituras multi-parent y borrados administrativos con pruebas entre tenants. |
| **Alta — integridad** | `google_ads_metric` no tiene unique por su grano lógico (org/campaña/ad group/fecha); sus índices son separados. | `src/app/api/google-ads/metrics/route.ts` hace SELECT `FOR UPDATE` y luego inserta si no existe, pero sin fila previa no hay key/row que bloquear: dos POST concurrentes podrían insertar duplicados. No se ejecutó esa carrera. |
| **Media — integridad** | No hay unique para el lead principal de un contacto. | `lead.is_primary` es boolean y el esquema permite varias oportunidades; los lectores eligen/preferencian el principal, pero dos writers podrían marcar más de uno. |
| **Media — integridad/performance** | `member` no declara unique `(organization_id,user_id)` ni índice explícito por esa pareja en `schema.ts` o SQL rastreado. | Podrían existir memberships duplicadas si un writer no deduplica, y búsquedas de membership no tienen un índice específico de la pareja. Verificar expectativa de Better Auth y datos antes de decidir una constraint. |
| **Media — unicidad externa** | `message.wa_message_id` usa UNIQUE global, no compuesto por organización/proveedor. | Si se llena con IDs que no son globales en todos los canales/tenants, un ID repetido puede causar conflicto ajeno. El mismo modelo también dispone `provider + provider_account + provider_message_id`, pero esos campos no forman una unique key. |
| **Alta — schema vs migración** | La constraint SQL `catalog_product_estado_check` de `0093_inventario_ficha.sql` permite `disponible`, `reservado`, `vendido`, `rentado`, `retirado`; `src/lib/catalog-schema.ts` también permite `borrador`, y el cliente lo envía para guardar un borrador. | Si la constraint de la migración está instalada, crear/actualizar una ficha `borrador` es rechazada por PostgreSQL aunque Zod la acepte. `schema.ts` no declara ese `CHECK`, y `db:guard` no detecta la discordancia modelo/migración. |
| **Media — concurrencia/calendario** | La restricción de cita activa unique `(organization_id,scheduled_at)` no incluye `user_id` ni actividad. | Dos miembros no pueden tener citas `agendada` a la misma hora en la organización aunque existan calendarios por usuario. Puede ser la regla de capacidad buscada; si se espera disponibilidad paralela por asesor, la clave del índice no representa ese caso. |
| **Media — integridad** | Relaciones denormalizadas sin constraints entre sí. | Ejemplos: `lead_stage_event.contact_id` puede no ser el contacto de `lead_id`; `project_task.step_key` no garantiza que exista un `project_step` del proyecto; `booking` puede combinar referencias de tenant/contacto/proyecto independientes. |
| **Media — esquema/migraciones** | Parte de los `CHECK` existentes solo aparece en SQL de migraciones y no está declarada como `check()` en el modelo Drizzle. | Ejemplos: `0093_inventario_ficha` (tipo/estado; el estado ya fue alineado en `0135` y en `schema.ts`), `0079_project_templates` (JSON shape), `0084_branches`, `0088_product_images`, `0090_product_costs`, `0102_modulo_insumos`, `0127_contact_note_attachments`, `0129_contact_consent_audit` y `0131_company_debts`. El guard de migraciones verifica journal/archivos/hashes, no esta paridad; cambios futuros de esquema deben tratar estas restricciones como parte del contrato SQL real. |
| **Media — integridad** | Columnas de estado y tipo son mayormente `varchar` sin `CHECK`; solo colas/finanzas y algunas migraciones tienen listas/rangos DB. | Valores inesperados pueden persistir si un writer evita Zod/servicio. La validación está distribuida entre Route Handlers, servicios y workers. |
| **Baja/Media — performance** | `google_ads_metric` filtra por org, fechas y campaña, pero tiene índices individuales `(org)`, `(campaign_id)`, `(date)`, no compuesto de consulta. | Según selectividad/tamaño, Postgres puede requerir bitmap/heap scans. Hace falta medir con `EXPLAIN (ANALYZE, BUFFERS)` en datos representativos antes de cambiar índices. |
| **Baja/Media — performance** | Algunos índices de alto volumen no empiezan por organización o contienen claves de baja selectividad (p. ej. `message.wa_message_id` único global, `caltodo_task.completed`). | La utilidad depende de las consultas reales; no es evidencia por sí sola de una regresión. Revisar planes y cardinalidad antes de añadir o reemplazar índices. |
| **Media — retención/PII** | Colas almacenan payloads y mensajes/correos contienen texto/JSON de usuarios. | `inbound_webhook_event.raw_body` se limpia al procesar con éxito; los eventos fallidos pueden retenerlo hasta la poda terminal. `email_message.body_text/body_html` y snapshots `raw` no muestran TTL propio en el modelo. Definir retención y verificar cifrado/acceso operativo de volúmenes/backups. |

## Contraste con migraciones y limitaciones

- En la auditoría la última entrada del journal era `0133_company_debt_payment_schedule_snapshot`; el trabajo posterior añadió `0134_business_audit_log` y `0135_catalog_product_estado_borrador` con sus archivos SQL y `db:guard` verde. Las migraciones son versionadas y el arranque las aplica, pero esta inspección no comparó contra una base desplegada ni comprobó su ledger real.
- El esquema contiene compatibilidad histórica: p. ej. nombres físicos `watsi_conversation`/`watsi_message` para Copiloto; el nombre de la exportación TypeScript no siempre coincide con la tabla física.
- El contrato aquí se limita a FKs/índices/constraints observables en `schema.ts` y migraciones del repositorio. No se ejecutaron `db:migrate`, `drizzle-kit`, consultas, backups, alteraciones ni eliminación de registros.
- `docs/modelo-datos.md` es un snapshot antiguo (`5ce91e2`, líneas/rangos previos). Para el estado presente se usó `schema.ts` y el journal actual.
