# Referencia técnica del CRM

> Archivo generado con `pnpm docs:referencia`. No lo edites a mano: se lee del código.
> La explicación de cada parte está en el [manual del sistema](MANUAL.md).

| Qué | Cuántas |
| --- | --- |
| Pantallas | 107 |
| Direcciones de API | 416 |
| Tablas declaradas en `schema.ts` | 197 |
| Migraciones registradas | 196 (última: `0205_asistente_funciones`, `when` 1798700000062) |
| Procesos de fondo | 27 |
| Variables de entorno | 91 |

## Pantallas

| Dirección | Archivo |
| --- | --- |
| `/` | `src/app/page.tsx` |
| `/[advisorSlug]` | `src/app/[advisorSlug]/page.tsx` |
| `/agent` | `src/app/(app)/agent/page.tsx` |
| `/automations` | `src/app/(app)/automations/page.tsx` |
| `/avance/[token]` | `src/app/avance/[token]/page.tsx` |
| `/balance` | `src/app/(app)/balance/page.tsx` |
| `/bookings` | `src/app/(app)/bookings/page.tsx` |
| `/branches` | `src/app/(app)/branches/page.tsx` |
| `/broadcasts` | `src/app/(app)/broadcasts/page.tsx` |
| `/c/[slug]` | `src/app/c/[slug]/page.tsx` |
| `/catalog` | `src/app/(app)/catalog/page.tsx` |
| `/commercial` | `src/app/(app)/commercial/page.tsx` |
| `/contacts` | `src/app/(app)/contacts/page.tsx` |
| `/contacts/salud` | `src/app/(app)/contacts/salud/page.tsx` |
| `/contratos` | `src/app/(app)/contratos/page.tsx` |
| `/copiloto` | `src/app/(app)/copiloto/page.tsx` |
| `/crear-negocio` | `src/app/(auth)/crear-negocio/page.tsx` |
| `/cuenta` | `src/app/(app)/cuenta/page.tsx` |
| `/dashboard` | `src/app/(app)/dashboard/page.tsx` |
| `/dashboard/inmobiliario` | `src/app/(app)/dashboard/inmobiliario/page.tsx` |
| `/dashboard/reporte` | `src/app/(app)/dashboard/reporte/page.tsx` |
| `/dashboard/trazabilidad` | `src/app/(app)/dashboard/trazabilidad/page.tsx` |
| `/email` | `src/app/(app)/email/page.tsx` |
| `/embed/webchat` | `src/app/embed/webchat/page.tsx` |
| `/entrega/[token]` | `src/app/entrega/[token]/page.tsx` |
| `/expedientes` | `src/app/(app)/expedientes/page.tsx` |
| `/fotos` | `src/app/(app)/fotos/page.tsx` |
| `/hojas` | `src/app/(app)/hojas/page.tsx` |
| `/hojas/[id]` | `src/app/(app)/hojas/[id]/page.tsx` |
| `/ia-automatizacion` | `src/app/(app)/ia-automatizacion/page.tsx` |
| `/inbox` | `src/app/(app)/inbox/page.tsx` |
| `/inicio` | `src/app/(app)/inicio/page.tsx` |
| `/inteligencia` | `src/app/(app)/inteligencia/page.tsx` |
| `/inventario/[slug]` | `src/app/inventario/[slug]/page.tsx` |
| `/inventario/[slug]/[id]` | `src/app/inventario/[slug]/[id]/page.tsx` |
| `/inventario/[slug]/asesor` | `src/app/inventario/[slug]/asesor/page.tsx` |
| `/inventario/[slug]/publicar` | `src/app/inventario/[slug]/publicar/page.tsx` |
| `/inventario/[slug]/ser-asesor` | `src/app/inventario/[slug]/ser-asesor/page.tsx` |
| `/l/[slug]` | `src/app/l/[slug]/page.tsx` |
| `/l/[slug]/[advisorSlug]` | `src/app/l/[slug]/[advisorSlug]/page.tsx` |
| `/lab` | `src/app/(app)/lab/page.tsx` |
| `/legal/[documento]` | `src/app/legal/[documento]/page.tsx` |
| `/login` | `src/app/(auth)/login/page.tsx` |
| `/modulo-insumos` | `src/app/(app)/modulo-insumos/page.tsx` |
| `/notificaciones` | `src/app/(app)/notificaciones/page.tsx` |
| `/pipeline` | `src/app/(app)/pipeline/page.tsx` |
| `/projects` | `src/app/(app)/projects/page.tsx` |
| `/prospectos` | `src/app/(app)/prospectos/page.tsx` |
| `/publicaciones` | `src/app/(app)/publicaciones/page.tsx` |
| `/quotes` | `src/app/(app)/quotes/page.tsx` |
| `/recordatorios` | `src/app/(app)/recordatorios/page.tsx` |
| `/recuperar` | `src/app/(auth)/recuperar/page.tsx` |
| `/register` | `src/app/(auth)/register/page.tsx` |
| `/segmentos` | `src/app/(app)/segmentos/page.tsx` |
| `/settings` | `src/app/(app)/settings/page.tsx` |
| `/settings/activity` | `src/app/(app)/settings/activity/page.tsx` |
| `/settings/ads` | `src/app/(app)/settings/ads/page.tsx` |
| `/settings/agent` | `src/app/(app)/settings/agent/page.tsx` |
| `/settings/branding` | `src/app/(app)/settings/branding/page.tsx` |
| `/settings/business` | `src/app/(app)/settings/business/page.tsx` |
| `/settings/calendar` | `src/app/(app)/settings/calendar/page.tsx` |
| `/settings/connections` | `src/app/(app)/settings/connections/page.tsx` |
| `/settings/consents` | `src/app/(app)/settings/consents/page.tsx` |
| `/settings/copiloto` | `src/app/(app)/settings/copiloto/page.tsx` |
| `/settings/cotizaciones` | `src/app/(app)/settings/cotizaciones/page.tsx` |
| `/settings/cuenta` | `src/app/(app)/settings/cuenta/page.tsx` |
| `/settings/data-cleanup` | `src/app/(app)/settings/data-cleanup/page.tsx` |
| `/settings/diagnostics` | `src/app/(app)/settings/diagnostics/page.tsx` |
| `/settings/email` | `src/app/(app)/settings/email/page.tsx` |
| `/settings/ficha` | `src/app/(app)/settings/ficha/page.tsx` |
| `/settings/google` | `src/app/(app)/settings/google/page.tsx` |
| `/settings/google-business` | `src/app/(app)/settings/google-business/page.tsx` |
| `/settings/google-datos` | `src/app/(app)/settings/google-datos/page.tsx` |
| `/settings/instagram` | `src/app/(app)/settings/instagram/page.tsx` |
| `/settings/integrations` | `src/app/(app)/settings/integrations/page.tsx` |
| `/settings/intel` | `src/app/(app)/settings/intel/page.tsx` |
| `/settings/inventory` | `src/app/(app)/settings/inventory/page.tsx` |
| `/settings/marketing` | `src/app/(app)/settings/marketing/page.tsx` |
| `/settings/mercado-libre` | `src/app/(app)/settings/mercado-libre/page.tsx` |
| `/settings/messenger` | `src/app/(app)/settings/messenger/page.tsx` |
| `/settings/modules` | `src/app/(app)/settings/modules/page.tsx` |
| `/settings/monitoreo-web` | `src/app/(app)/settings/monitoreo-web/page.tsx` |
| `/settings/notifications` | `src/app/(app)/settings/notifications/page.tsx` |
| `/settings/performance` | `src/app/(app)/settings/performance/page.tsx` |
| `/settings/pipelines` | `src/app/(app)/settings/pipelines/page.tsx` |
| `/settings/plan` | `src/app/(app)/settings/plan/page.tsx` |
| `/settings/portales` | `src/app/(app)/settings/portales/page.tsx` |
| `/settings/reparto` | `src/app/(app)/settings/reparto/page.tsx` |
| `/settings/roles` | `src/app/(app)/settings/roles/page.tsx` |
| `/settings/saas` | `src/app/(app)/settings/saas/page.tsx` |
| `/settings/security` | `src/app/(app)/settings/security/page.tsx` |
| `/settings/servicios` | `src/app/(app)/settings/servicios/page.tsx` |
| `/settings/sessions` | `src/app/(app)/settings/sessions/page.tsx` |
| `/settings/suppliers` | `src/app/(app)/settings/suppliers/page.tsx` |
| `/settings/team` | `src/app/(app)/settings/team/page.tsx` |
| `/settings/tiktok` | `src/app/(app)/settings/tiktok/page.tsx` |
| `/settings/waha` | `src/app/(app)/settings/waha/page.tsx` |
| `/settings/webchat` | `src/app/(app)/settings/webchat/page.tsx` |
| `/settings/webhooks` | `src/app/(app)/settings/webhooks/page.tsx` |
| `/settings/whatsapp` | `src/app/(app)/settings/whatsapp/page.tsx` |
| `/settings/whatsapp/meta` | `src/app/(app)/settings/whatsapp/meta/page.tsx` |
| `/settings/wordpress-panel-crm` | `src/app/(app)/settings/wordpress-panel-crm/page.tsx` |
| `/settings/zernio` | `src/app/(app)/settings/zernio/page.tsx` |
| `/suppliers` | `src/app/(app)/suppliers/page.tsx` |
| `/suspendido` | `src/app/(auth)/suspendido/page.tsx` |
| `/tareas` | `src/app/(app)/tareas/page.tsx` |
| `/volantes` | `src/app/(app)/volantes/page.tsx` |

## API

«Propio de la ruta» quiere decir que no usa los ayudantes de sesión: comprueba otra cosa (firma, clave o token) o es pública.

### /api/account

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/account/asistentes` | GET, POST, DELETE | Sesión |
| `/api/account/password` | POST | Sesión |
| `/api/account/perfil-asesor` | GET, PUT | Sesión |
| `/api/account/perfil-asesor/foto` | POST | Sesión |

### /api/admin

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/admin/backups` | GET, POST | Propietario |
| `/api/admin/backups/oauth/callback` | GET | Propietario |
| `/api/admin/data-cleanup` | POST | Propietario |
| `/api/admin/data-cleanup/backups/[id]` | GET | Propietario |
| `/api/admin/data-cleanup/backups/[id]/files` | GET | Propietario |
| `/api/admin/data-cleanup/preview` | POST | Propietario |
| `/api/admin/data-leftovers` | GET, POST | Propietario |
| `/api/admin/operations` | GET, POST | Propietario |
| `/api/admin/performance` | GET | Propietario |
| `/api/admin/providers` | GET | Propietario |
| `/api/admin/security` | GET, POST | Propietario |
| `/api/admin/storage` | GET, POST | Propietario |

### /api/ads

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/ads/campaigns` | GET | Administración |

### /api/agent

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/agent/profile` | GET, PUT | Propietario |

### /api/analytics

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/analytics/dashboard` | GET | Administración |
| `/api/analytics/ga4/test` | POST | Administración |

### /api/auth

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/auth/[...all]` | GET, POST | Propio de la ruta |
| `/api/auth/organization` | POST | Propio de la ruta |

### /api/automation-flows

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/automation-flows` | GET, PUT, DELETE | Administración |
| `/api/automation-flows/run` | POST | Administración |

### /api/automations

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/automations/channels` | GET | Sesión |
| `/api/automations/executions` | GET | Administración |
| `/api/automations/followup` | POST | Sesión |
| `/api/automations/metrics` | GET | Administración |
| `/api/automations/rules` | GET, POST | Propietario |

### /api/bookings

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/bookings` | GET, POST | Sesión |
| `/api/bookings/[id]` | PATCH, DELETE | Sesión; el asesor, solo lo suyo |

### /api/bot

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/bot/availability` | GET | Propio de la ruta |
| `/api/bot/bookings` | POST, PATCH | Propio de la ruta |
| `/api/bot/context` | GET | Propio de la ruta |
| `/api/bot/ficha` | PUT | Propio de la ruta |
| `/api/bot/handoff` | POST | Propio de la ruta |
| `/api/bot/media/[mediaId]` | GET | Propio de la ruta |
| `/api/bot/messages` | POST | Propio de la ruta |
| `/api/bot/profile` | GET | Propio de la ruta |
| `/api/bot/reset` | POST | Propio de la ruta |
| `/api/bot/typing` | POST | Propio de la ruta |

### /api/branches

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/branches` | GET, POST | Administración, Sesión |
| `/api/branches/[id]` | PATCH, DELETE | Administración |
| `/api/branches/[id]/inventory` | GET, PUT, DELETE | Administración, Sesión |

### /api/branding

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/branding/app-icon` | GET | Propio de la ruta |
| `/api/branding/favicon` | GET | Propio de la ruta |

### /api/broadcasts

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/broadcasts` | GET, POST | `broadcasts:access` |
| `/api/broadcasts/[id]` | GET | `broadcasts:access` |
| `/api/broadcasts/[id]/pause` | POST | `broadcasts:access` |
| `/api/broadcasts/[id]/start` | POST | `broadcasts:access` |
| `/api/broadcasts/preview` | POST | `broadcasts:access` |

### /api/calendar

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/calendar/availability` | GET | Sesión |
| `/api/calendar/settings` | GET, PUT | Sesión |
| `/api/calendar/tasks` | GET | Sesión |

### /api/catalog

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/catalog` | GET, POST | `catalog:access` |
| `/api/catalog/[id]` | GET, PATCH, DELETE | `catalog:access` |
| `/api/catalog/[id]/costs` | GET, PUT | `catalog:access` |
| `/api/catalog/[id]/ficha` | GET | `catalog:access` |
| `/api/catalog/[id]/images` | GET, POST, PATCH | `catalog:access` |
| `/api/catalog/[id]/send` | POST | `catalog:access` |
| `/api/catalog/export` | GET | `catalog:access` |
| `/api/catalog/flyer` | GET, POST, PUT | `catalog:access` |
| `/api/catalog/flyer/templates` | POST | `catalog:access` |
| `/api/catalog/flyer/templates/[id]` | PATCH, DELETE | `catalog:access` |
| `/api/catalog/from-link` | POST | `catalog:access` |
| `/api/catalog/from-link/photo` | POST | `catalog:access` |
| `/api/catalog/images/[imageId]` | DELETE | `catalog:access` |
| `/api/catalog/images/[imageId]/ficha` | POST | `catalog:access` |
| `/api/catalog/import` | POST | `catalog:access` |
| `/api/catalog/landing` | PATCH | Administración |
| `/api/catalog/landing/mio` | PATCH | Sesión |
| `/api/catalog/location-from-map-url` | POST | `catalog:access` |
| `/api/catalog/public/[org]/[slug]` | GET | Propio de la ruta |
| `/api/catalog/public/[org]/[slug]/lead` | POST | Propio de la ruta |
| `/api/catalog/submissions` | GET | Administración |
| `/api/catalog/submissions/[id]` | PATCH | Administración |

### /api/charges

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/charges` | GET, POST, DELETE | `charges:access` |

### /api/cierres

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/cierres/[id]` | DELETE | `contacts:access` |

### /api/commercial

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/commercial` | GET | Administración |
| `/api/commercial/campaigns` | GET, POST | Administración |
| `/api/commercial/campaigns/[id]` | GET, PATCH, DELETE | Administración |
| `/api/commercial/marketplace-orders` | GET, POST | Administración |
| `/api/commercial/marketplace-orders/[id]` | PATCH, DELETE | Administración |
| `/api/commercial/service-costs` | GET, POST | Sesión |
| `/api/commercial/service-costs/[id]` | PATCH, DELETE | Sesión |

### /api/connect

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/connect/user-token` | GET, DELETE | Propio de la ruta |
| `/api/connect/v1/integrations` | GET | Propio de la ruta |
| `/api/connect/v1/inventory` | GET, POST | Propio de la ruta |
| `/api/connect/v1/inventory/[id]` | GET | Propio de la ruta |
| `/api/connect/v1/leads` | POST | Propio de la ruta |
| `/api/connect/v1/me` | GET | Propio de la ruta |
| `/api/connect/v1/overview` | GET | Propio de la ruta |
| `/api/connect/v1/panel` | GET, POST, DELETE | Propio de la ruta |
| `/api/connect/v1/report` | POST | Propio de la ruta |
| `/api/connect/v1/webhooks/[id]` | GET, POST | Propio de la ruta |
| `/api/connect/v1/webhooks/register` | POST | Propio de la ruta |

### /api/contact-type-labels

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/contact-type-labels` | GET | Sesión |

### /api/contacts

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/contacts` | GET, POST, DELETE | `contacts:access` |
| `/api/contacts/[id]` | GET, PATCH, DELETE | `contacts:access` |
| `/api/contacts/[id]/cierres` | GET, POST | `contacts:access` |
| `/api/contacts/[id]/notes` | GET, POST | `contacts:access` |
| `/api/contacts/[id]/notes/[noteId]/attachments/[attachmentId]` | GET | `contacts:access` |
| `/api/contacts/[id]/trayecto` | GET | `contacts:access` |
| `/api/contacts/export` | GET | Sesión |
| `/api/contacts/import` | POST | Sesión |

### /api/contratos

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/contratos` | GET, POST | `contratos:access` |
| `/api/contratos/[id]` | DELETE | `contratos:access` |
| `/api/contratos/docx` | POST | `contratos:access` |
| `/api/contratos/pdf` | POST | `contratos:access` |
| `/api/contratos/plantillas` | GET, POST, DELETE | `contratos:access` |

### /api/conversations

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/conversations` | GET | Sesión |
| `/api/conversations/[id]` | PATCH, DELETE | Sesión |
| `/api/conversations/[id]/messages` | GET, POST | Sesión |
| `/api/conversations/[id]/messages/media` | POST | Sesión |
| `/api/conversations/unread` | GET | Sesión |

### /api/copilot

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/copilot/chat` | POST | Sesión |
| `/api/copilot/chat/stream` | POST | Sesión |
| `/api/copilot/conversations` | GET, POST | Sesión |
| `/api/copilot/conversations/[id]` | GET, DELETE | Sesión |
| `/api/copilot/knowledge` | GET, POST, DELETE | Sesión |
| `/api/copilot/settings` | GET, PUT | Propietario |

### /api/dashboard

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/dashboard` | GET | Sesión |
| `/api/dashboard/captacion` | GET | Sesión |
| `/api/dashboard/catalogo` | GET | Sesión |
| `/api/dashboard/errors` | GET | Administración |
| `/api/dashboard/inmobiliario` | GET, PUT | Administración, Sesión |
| `/api/dashboard/ops` | GET | Sesión |

### /api/debts

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/debts` | GET, POST | `finances:access` |
| `/api/debts/[id]` | PATCH, DELETE | `finances:access` |
| `/api/debts/[id]/payments` | POST | `finances:access` |

### /api/email

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/email/accounts` | GET, POST | `settings:access` |
| `/api/email/accounts/[id]` | PATCH, DELETE | `settings:access` |
| `/api/email/accounts/[id]/sync` | POST | `settings:access` |
| `/api/email/accounts/[id]/test` | POST | `settings:access` |
| `/api/email/archive` | POST, DELETE | Sesión |
| `/api/email/messages` | GET, POST | Sesión |
| `/api/email/messages/[id]` | PATCH, DELETE | Sesión |
| `/api/email/stats` | GET | Sesión |
| `/api/email/threads` | GET | Sesión |

### /api/email-campaigns

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/email-campaigns` | GET, POST | `broadcasts:access` |
| `/api/email-campaigns/audience` | GET, POST | `broadcasts:access` |
| `/api/email-campaigns/parse` | POST | `broadcasts:access` |
| `/api/email-campaigns/templates` | GET, POST | `broadcasts:access` |
| `/api/email-campaigns/templates/[id]` | GET, DELETE | `broadcasts:access` |

### /api/events

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/events` | GET | Propio de la ruta |

### /api/expedientes

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/expedientes` | GET, POST | `expedientes:access` |
| `/api/expedientes/[id]` | PATCH, DELETE | `expedientes:access` |
| `/api/expedientes/[id]/balance` | GET, PATCH | `finances:access` |
| `/api/expedientes/[id]/balance/gastos` | GET, POST, DELETE | `expenses:access` |
| `/api/expedientes/[id]/balance/ingresos` | GET | `finances:access` |
| `/api/expedientes/carpetas` | GET, POST, DELETE | `expedientes:access` |
| `/api/expedientes/documentos` | GET, POST | `expedientes:access` |
| `/api/expedientes/documentos/[id]` | GET, DELETE | `expedientes:access` |

### /api/expenses

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/expenses` | GET, POST, DELETE | `expenses:access` |

### /api/finances

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/finances/balance` | GET | `finances:access` |
| `/api/finances/goals` | GET, POST | `finances:access` |
| `/api/finances/goals/[id]` | PATCH, DELETE | `finances:access` |
| `/api/finances/receivables` | POST | `finances:access` |

### /api/google

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/google/connect` | POST | Propietario |
| `/api/google/connections` | GET | Propietario |
| `/api/google/disconnect` | POST | Propietario |
| `/api/google/report` | GET | Propietario |
| `/api/google/resources` | GET, POST | Propietario |
| `/api/google/service-account` | POST | Propietario |

### /api/google-ads

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/google-ads/metrics` | GET, POST | Administración |

### /api/health

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/health` | GET | Propio de la ruta |

### /api/health-score

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/health-score` | GET, PUT | Sesión |
| `/api/health-score/[id]` | GET | Sesión |

### /api/hojas

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/hojas` | GET, POST | `spreadsheets:access` |
| `/api/hojas/[id]` | GET, PUT, PATCH, DELETE | `spreadsheets:access` |

### /api/inicio

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/inicio/acciones/[id]` | POST | Sesión |
| `/api/inicio/command` | POST | Sesión |
| `/api/inicio/pendientes` | GET | Sesión |

### /api/integrations

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/integrations/[provider]` | GET, POST, DELETE | Propietario |
| `/api/integrations/[provider]/test` | POST | Propietario |

### /api/intel

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/intel/compare` | GET | Sesión |
| `/api/intel/content` | GET | Sesión |
| `/api/intel/geo` | GET, POST | Sesión |
| `/api/intel/gt` | GET | Sesión |
| `/api/intel/gt/ingest` | POST | Sesión |
| `/api/intel/ingest` | POST | Sesión |
| `/api/intel/jobs/[id]` | GET | Sesión |
| `/api/intel/keyword` | GET | Sesión |
| `/api/intel/monitor` | POST | Sesión |
| `/api/intel/suggest` | GET | Sesión |
| `/api/intel/trending` | GET, POST | Sesión |
| `/api/intel/trends` | GET | Sesión |

### /api/kb

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/kb` | GET, POST | Propietario |
| `/api/kb/[id]` | PATCH, DELETE | Propietario |
| `/api/kb/size` | GET | Propietario |

### /api/lab

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/lab/chat` | POST | Administración |
| `/api/lab/runs` | GET, POST | Administración |
| `/api/lab/runs/[id]` | GET | Administración |
| `/api/lab/suggestions/apply` | POST | Administración |

### /api/lumark-connect

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/lumark-connect/v1/clients` | POST | Propio de la ruta |
| `/api/lumark-connect/v1/contacts` | POST | Propio de la ruta |
| `/api/lumark-connect/v1/global-channel/inventory` | GET | Propio de la ruta |
| `/api/lumark-connect/v1/site` | GET | Propio de la ruta |
| `/api/lumark-connect/v1/site/admin` | GET, PUT | Propio de la ruta |
| `/api/lumark-connect/v1/site/clicks` | POST | Propio de la ruta |
| `/api/lumark-connect/v1/site/leads` | POST | Propio de la ruta |
| `/api/lumark-connect/v1/team` | GET | Propio de la ruta |

### /api/media

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/media/[assetId]` | GET | Sesión |
| `/api/media/[assetId]/transcription` | POST | Sesión |
| `/api/media/public/[orgId]/[...path]` | GET | Propio de la ruta |
| `/api/media/public/[orgId]/[filename]` | GET | Propio de la ruta |

### /api/members

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/members` | GET | Sesión |

### /api/modulo-insumos

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/modulo-insumos` | GET, POST | Sesión |
| `/api/modulo-insumos/elaboraciones` | GET, POST | Sesión |
| `/api/modulo-insumos/elaboraciones/[id]` | PATCH | Sesión |
| `/api/modulo-insumos/instructivos` | GET, POST | Sesión |
| `/api/modulo-insumos/instructivos/[id]` | GET, PUT, PATCH, DELETE | Administración, Sesión |
| `/api/modulo-insumos/instructivos/[id]/duplicate` | POST | Sesión |
| `/api/modulo-insumos/insumos/[id]` | PATCH, DELETE | Sesión |
| `/api/modulo-insumos/proyeccion` | POST | Sesión |

### /api/notifications

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/notifications` | GET | Sesión |
| `/api/notifications/dismiss` | POST | Sesión |
| `/api/notifications/preferences` | GET, PUT | Sesión |
| `/api/notifications/push` | GET, POST, DELETE | Sesión |
| `/api/notifications/push/[id]` | DELETE | Sesión |
| `/api/notifications/push/here` | POST | Sesión |
| `/api/notifications/push/opened` | POST | Sesión |
| `/api/notifications/push/test` | POST | Sesión |
| `/api/notifications/read` | POST | Sesión |

### /api/pipeline

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/pipeline/board` | GET | Sesión |
| `/api/pipeline/leads` | POST | Sesión |
| `/api/pipeline/leads/[id]` | PATCH, DELETE | Sesión |
| `/api/pipeline/stages` | GET, POST | Sesión |
| `/api/pipeline/stages/[id]` | PATCH, DELETE | Sesión |
| `/api/pipeline/stages/reorder` | POST | Sesión |
| `/api/pipeline/stats` | GET | Sesión |

### /api/pipelines

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/pipelines` | GET, POST, DELETE | Sesión |

### /api/project-templates

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/project-templates` | GET, POST | Administración, Sesión |
| `/api/project-templates/[id]` | GET, PUT, DELETE | Administración, Sesión |

### /api/projects

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/projects` | GET, POST | Sesión |
| `/api/projects/[id]` | GET, POST, PATCH, DELETE | Sesión |
| `/api/projects/[id]/control` | GET, POST | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/items` | GET, POST | Sesión |
| `/api/projects/[id]/items/[itemId]` | PATCH, DELETE | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/pdf` | GET | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/quotes` | GET, POST | Sesión |
| `/api/projects/[id]/quotes/[quoteId]` | DELETE | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/report` | GET | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/stages` | GET | Sesión |
| `/api/projects/[id]/status` | POST | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/steps` | GET, POST | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/steps/[stepKey]` | PUT, PATCH | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/tasks` | GET, POST | Sesión |
| `/api/projects/[id]/tasks/[taskId]` | PATCH, DELETE | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/tasks/[taskId]/step` | PATCH | Sesión; el asesor, solo lo suyo |
| `/api/projects/[id]/transition` | POST | Sesión; el asesor, solo lo suyo |
| `/api/projects/task-counts` | GET | Sesión |

### /api/prospects

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/prospects` | GET | Sesión |
| `/api/prospects/dismiss` | POST, DELETE | Sesión |

### /api/public

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/public/avance/[token]` | POST | Propio de la ruta |
| `/api/public/deliveries/[token]` | POST | Propio de la ruta |
| `/api/public/inventario/[slug]/asesor` | POST | Propio de la ruta |
| `/api/public/inventario/[slug]/foto/[id]` | GET | Propio de la ruta |
| `/api/public/inventario/[slug]/logo` | GET | Propio de la ruta |
| `/api/public/inventario/[slug]/propiedades` | POST | Propio de la ruta |
| `/api/public/inventario/[slug]/ser-asesor` | POST | Propio de la ruta |
| `/api/public/inventario/[slug]/visita` | POST | Propio de la ruta |

### /api/publicaciones

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/publicaciones` | GET, POST | Propio de la ruta |
| `/api/publicaciones/[id]` | PATCH, DELETE | Propio de la ruta |
| `/api/publicaciones/[id]/cancelar` | POST | Propio de la ruta |
| `/api/publicaciones/[id]/reintentar` | POST | Propio de la ruta |
| `/api/publicaciones/[id]/reusar` | POST | Propio de la ruta |
| `/api/publicaciones/fotos` | POST | Propio de la ruta |
| `/api/publicaciones/plantillas` | GET, PUT | Propio de la ruta |
| `/api/publicaciones/propiedades` | GET | Propio de la ruta |
| `/api/publicaciones/propiedades/[id]` | GET | Propio de la ruta |
| `/api/publicaciones/video` | POST | Propio de la ruta |

### /api/quotes

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/quotes` | GET, POST | `quotes:access` |
| `/api/quotes/[id]` | GET, POST, PATCH | `quotes:access` |
| `/api/quotes/[id]/pdf` | GET | `quotes:access` |
| `/api/quotes/[id]/send` | POST | `quotes:access` |
| `/api/quotes/[id]/status` | POST | `quotes:access` |

### /api/recordatorios

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/recordatorios` | GET, POST | Sesión |
| `/api/recordatorios/[id]` | PATCH, DELETE | Sesión |
| `/api/recordatorios/[id]/estado` | POST | Sesión |
| `/api/recordatorios/sonando` | GET | Sesión |

### /api/rentas

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/rentas/cargos` | POST | Sesión |
| `/api/rentas/contratos` | GET, POST | Sesión |
| `/api/rentas/contratos/[id]` | PATCH, DELETE | Sesión; el asesor, solo lo suyo |

### /api/reports

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/reports` | GET, PUT | Administración |
| `/api/reports/pdf` | GET | Administración |
| `/api/reports/send` | POST | Administración |

### /api/search

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/search` | GET | Sesión |

### /api/segments

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/segments` | GET, POST | Sesión |
| `/api/segments/saved` | PUT, DELETE | Sesión |

### /api/seguimiento

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/seguimiento` | GET | Sesión |
| `/api/seguimiento/[kind]/[id]` | POST | Sesión |

### /api/service-orders

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/service-orders` | GET | Sesión |
| `/api/service-orders/[id]` | GET, PATCH | Sesión |

### /api/settings

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/settings/activity` | GET | Administración |
| `/api/settings/advisor-catalog/configs` | GET, PUT | `settings:access` |
| `/api/settings/advisor-catalog/embed-bindings` | POST, DELETE | `settings:access` |
| `/api/settings/advisor-catalog/landing` | PUT, DELETE | `settings:access` |
| `/api/settings/advisor-catalog/themes` | GET, POST | `settings:access` |
| `/api/settings/advisor-portals` | GET, PUT | `settings:access` |
| `/api/settings/advisor-portals/media` | POST | `settings:access` |
| `/api/settings/advisor-portals/web-link` | POST, DELETE | `settings:access` |
| `/api/settings/ai` | GET, PUT, DELETE | Propietario |
| `/api/settings/ai/backup` | GET, PUT, PATCH, DELETE | Propietario |
| `/api/settings/ai/test` | POST | Propietario |
| `/api/settings/ai/usage` | GET | Propietario |
| `/api/settings/assistant` | GET, PUT | Propietario |
| `/api/settings/avatar` | PATCH | Sesión |
| `/api/settings/branding` | GET, PUT | Administración |
| `/api/settings/branding/favicon` | PUT, DELETE | Administración |
| `/api/settings/business` | GET, PUT | Sesión |
| `/api/settings/business/logo` | POST | Administración |
| `/api/settings/capi` | GET, PUT, DELETE | Propietario |
| `/api/settings/capi/events` | GET | Propietario |
| `/api/settings/clients` | GET, POST, PATCH, DELETE | Propietario |
| `/api/settings/connections-status` | GET | Propietario |
| `/api/settings/consents` | GET, POST | Sesión |
| `/api/settings/diagnostics` | GET, POST, PATCH | Propietario |
| `/api/settings/ficha-design` | GET, PUT | `settings:access` |
| `/api/settings/global-channel` | GET, POST | Propio de la ruta |
| `/api/settings/global-channel/[id]` | PATCH | Propio de la ruta |
| `/api/settings/global-channel/[id]/inventory` | GET, PUT | Propio de la ruta |
| `/api/settings/global-channel/[id]/site` | GET, PUT | Propio de la ruta |
| `/api/settings/google` | GET, PATCH, DELETE | Propietario |
| `/api/settings/google-business` | GET, PUT, DELETE | Propietario |
| `/api/settings/google-business/locations` | GET | Propietario |
| `/api/settings/google-business/sync` | POST | Propietario |
| `/api/settings/google-leads` | GET, POST, DELETE | Propietario |
| `/api/settings/google/app` | PUT | Propietario |
| `/api/settings/google/calendars` | GET | Sesión |
| `/api/settings/google/oauth/callback` | GET | Sesión |
| `/api/settings/google/oauth/start` | POST | Propietario |
| `/api/settings/google/personal` | GET, PATCH, DELETE | Sesión |
| `/api/settings/google/personal/oauth/start` | POST | Sesión |
| `/api/settings/google/test` | POST | Propietario |
| `/api/settings/instagram` | GET, PUT, DELETE | Propietario |
| `/api/settings/integrations` | GET, POST, PUT, PATCH, DELETE | `settings:access` |
| `/api/settings/intel` | GET, PUT, DELETE | Propietario |
| `/api/settings/intel/apify/test` | POST | Propietario |
| `/api/settings/intel/denue/test` | POST | Propietario |
| `/api/settings/intel/gt/test` | POST | Propietario |
| `/api/settings/intel/serpapi/test` | POST | Propietario |
| `/api/settings/intel/youtube/test` | POST | Propietario |
| `/api/settings/inventory` | GET, PATCH | Propietario |
| `/api/settings/mercado-libre` | GET, PUT, DELETE | Propietario |
| `/api/settings/messenger` | GET, PUT, DELETE | Propietario |
| `/api/settings/messenger/webhook` | GET, POST | Propietario |
| `/api/settings/meta-audiences` | GET, POST, PUT, DELETE | Propietario |
| `/api/settings/meta-leads` | GET, POST, PUT, DELETE | Propietario |
| `/api/settings/modules` | GET, PATCH | Propietario |
| `/api/settings/notifications/devices` | GET | Administración |
| `/api/settings/notifications/devices/[id]` | DELETE | Administración |
| `/api/settings/notifications/email` | GET, POST, PUT | Administración |
| `/api/settings/notifications/groups` | POST | Administración |
| `/api/settings/notifications/groups/[id]` | PUT, DELETE | Administración |
| `/api/settings/notifications/history` | GET | Administración |
| `/api/settings/notifications/history/[id]/retry` | POST | Administración |
| `/api/settings/notifications/rules` | GET, POST | Administración |
| `/api/settings/notifications/rules/[id]` | PUT, PATCH, DELETE | Administración |
| `/api/settings/notifications/rules/preview` | POST | Administración |
| `/api/settings/organizations` | GET, POST | Sesión |
| `/api/settings/reparto` | GET, PUT | Administración |
| `/api/settings/reparto/repartir` | POST | Administración |
| `/api/settings/saas` | GET | Propio de la ruta |
| `/api/settings/saas/businesses/[id]` | PUT | Propio de la ruta |
| `/api/settings/saas/businesses/[id]/payments` | POST | Propio de la ruta |
| `/api/settings/saas/businesses/[id]/status` | POST | Propio de la ruta |
| `/api/settings/saas/payments/[id]` | DELETE | Propio de la ruta |
| `/api/settings/saas/plans` | POST | Propio de la ruta |
| `/api/settings/saas/plans/[id]` | PUT, DELETE | Propio de la ruta |
| `/api/settings/sessions` | GET, DELETE | Administración |
| `/api/settings/social` | GET, PUT, DELETE | Propietario |
| `/api/settings/team` | GET, POST, PATCH, DELETE | Administración |
| `/api/settings/team/solicitudes` | GET | Administración |
| `/api/settings/team/solicitudes/[id]` | DELETE | Administración |
| `/api/settings/tiktok` | GET, PUT, DELETE | Propietario |
| `/api/settings/webchat` | GET, PUT | Propietario |
| `/api/settings/webhook` | GET | Propietario |
| `/api/settings/webhooks` | GET, POST | Propietario |
| `/api/settings/webhooks/[id]` | PATCH, DELETE | Propietario |
| `/api/settings/webhooks/[id]/deliveries` | GET | Propietario |
| `/api/settings/webhooks/[id]/test` | POST | Propietario |
| `/api/settings/whatsapp` | GET, PUT | Propietario |
| `/api/settings/whatsapp/test` | POST | Propietario |
| `/api/settings/whatsapp/waha` | GET, POST, PUT, DELETE | Propietario |
| `/api/settings/whatsapp/zernio` | GET, PUT, DELETE | Propietario |
| `/api/settings/wordpress-panel-crm` | GET, POST, DELETE | Propio de la ruta |
| `/api/settings/zernio/signature` | GET, POST | Propietario |
| `/api/settings/zoom` | GET, PUT, DELETE | Propietario |
| `/api/settings/zoom/test` | POST | Propietario |

### /api/suppliers

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/suppliers` | GET, POST | Sesión |
| `/api/suppliers/[id]` | GET, PATCH, DELETE | Sesión |
| `/api/suppliers/[id]/services` | GET, POST | Sesión |
| `/api/suppliers/[id]/services/[serviceId]` | PATCH, DELETE | Sesión |
| `/api/suppliers/categories` | GET, PUT | Administración, Sesión |

### /api/tareas

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/tareas` | GET, POST | Sesión |
| `/api/tareas/[id]` | PATCH, DELETE | Sesión; el asesor, solo lo suyo |

### /api/trazabilidad

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/trazabilidad` | GET | Sesión |
| `/api/trazabilidad/calidad` | GET, POST | Administración |
| `/api/trazabilidad/registros` | GET | Sesión |

### /api/volantes

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/volantes` | GET, POST | `catalog:access` |
| `/api/volantes/[id]` | PUT, DELETE | `catalog:access` |
| `/api/volantes/logos` | POST | `catalog:access` |
| `/api/volantes/logos/[id]` | GET | `catalog:access` |
| `/api/volantes/pdf` | POST | `catalog:access` |
| `/api/volantes/photos` | POST | `catalog:access` |
| `/api/volantes/photos/[id]` | GET | `catalog:access` |

### /api/webchat

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/webchat/[publicKey]` | GET | Propio de la ruta |
| `/api/webchat/[publicKey]/messages` | GET, POST | Propio de la ruta |

### /api/webhooks

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/webhooks/google-leads/[org]` | POST | Propio de la ruta |
| `/api/webhooks/ig/[webhookToken]` | GET, POST | Propio de la ruta |
| `/api/webhooks/messenger/[webhookToken]` | GET, POST | Propio de la ruta |
| `/api/webhooks/wa/[webhookToken]` | GET, POST | Propio de la ruta |
| `/api/webhooks/waha/[token]` | POST | Propio de la ruta |
| `/api/webhooks/zernio-whatsapp/[token]` | POST | Propio de la ruta |

### /api/whatsapp

| Dirección | Métodos | Acceso |
| --- | --- | --- |
| `/api/whatsapp/templates` | GET | Sesión |

## Tablas

| Tabla | Nombre en el código | Para qué |
| --- | --- | --- |
| `account` | `account` |  |
| `acquisition_channel` | `acquisitionChannel` | Catálogo de canales de adquisición (orgánico, pagado, directo, marketplace…). |
| `activity_event` | `activityEvent` |  |
| `ad_attribution` | `adAttribution` |  |
| `ad_creative` | `adCreative` | Creatividades (anuncios) asociadas a un conjunto o campaña. |
| `ad_set` | `adSet` | Conjuntos de anuncios dentro de una campaña. |
| `advisor_application` | `advisorApplication` | Personas que piden ser asesores desde la página pública. |
| `advisor_catalog_config` | `advisorCatalogConfig` | Configuración publicable/versionable del catálogo de cada asesor. |
| `advisor_catalog_publication_event` | `advisorCatalogPublicationEvent` | Auditoría append-only de publicaciones del catálogo. |
| `advisor_landing_assignment` | `advisorLandingAssignment` | Tema activo y overrides de un catálogo, con slug público propio. |
| `advisor_portal` | `advisorPortal` | Configuración del catálogo público individual de cada asesor. |
| `agent_profile` | `agentProfile` |  |
| `agent_test_case` | `agentTestCase` |  |
| `agent_test_run` | `agentTestRun` |  |
| `agent_turn` | `agentTurn` | Turnos IA durables. |
| `ai_usage` | `aiUsage` | Consumo de IA por día (migración 0171). |
| `alert_rule` | `alertRule` |  |
| `alert_rule_state` | `alertRuleState` | Último aviso de una regla sobre un mismo registro. |
| `app_event` | `appEvent` | Registro durable de eventos y cola del motor de reglas. |
| `assistant_action` | `assistantAction` | Lo que la IA de apoyo propuso o hizo, a petición de quién y cómo terminó. |
| `assistant_capability` | `assistantCapability` | Qué puede hacer la IA de apoyo en este negocio. |
| `attribution_event` | `attributionEvent` | Eventos de atribución first/last touch por contacto. |
| `audit_event` | `auditEvent` | Quién hizo qué, sobre qué y qué decía antes. |
| `automation_execution` | `automationExecution` | Durable follow-up queue and source of truth for automation metrics. |
| `booking` | `booking` |  |
| `branch` | `branch` | Sucursal del negocio. |
| `branch_inventory` | `branchInventory` | Cantidad de un producto del catálogo en una sucursal. |
| `broadcast_campaign` | `broadcastCampaign` | A persisted bulk-message campaign. |
| `broadcast_recipient` | `broadcastRecipient` | Durable recipient-level queue, idempotency, and delivery audit for a campaign. |
| `calendar_settings` | `calendarSettings` |  |
| `caltodo_settings` | `caltodoSettings` |  |
| `caltodo_task` | `caltodoTask` |  |
| `campaign` | `campaign` | Campañas de marketing (plataforma discriminatoria. |
| `campaign_insight` | `campaignInsight` | Insights diarios de campañas de anuncios (Meta Ads), sincronizados por el poller. |
| `capi_settings` | `capiSettings` |  |
| `catalog_assignment_history` | `catalogAssignmentHistory` |  |
| `catalog_embed_binding` | `catalogEmbedBinding` | Vínculos de embed. |
| `catalog_product` | `catalogProduct` |  |
| `charge` | `charge` |  |
| `closing` | `closing` | Un cierre por operación. |
| `company_debt` | `companyDebt` | Obligaciones pendientes de la empresa y sus pagos parciales. |
| `company_debt_payment` | `companyDebtPayment` |  |
| `connect_api_key` | `connectApiKey` |  |
| `connect_audit` | `connectAudit` |  |
| `connect_event` | `connectEvent` |  |
| `connect_integration` | `connectIntegration` |  |
| `connect_user_token` | `connectUserToken` | Token de sesión individual emitido por el CRM para un usuario de WordPress Connect. |
| `contact` | `contact` |  |
| `contact_assignment_history` | `contactAssignmentHistory` | Historial de altas y reasignaciones del responsable comercial. |
| `contact_consent_event` | `contactConsentEvent` |  |
| `contact_health` | `contactHealth` | Calificación diaria de cada cliente (migración 0173). |
| `contact_match` | `contactMatch` | Lo que una persona decidió sobre dos contactos que parecen el mismo. |
| `contact_note` | `contactNote` | Historial append-only de notas manuales y capturadas por la IA. |
| `contact_note_attachment` | `contactNoteAttachment` | Evidencia privada e inmutable adjunta a una nota de cliente. |
| `contract_document` | `contractDocument` |  |
| `conversation` | `conversation` |  |
| `conversion_event` | `conversionEvent` |  |
| `copilot_settings` | `copilotSettings` | Per-organization access selection for the read-only workspace Copilot. |
| `data_cleanup_backup` | `dataCleanupBackup` | Respaldo inmutable creado antes de una limpieza administrativa. |
| `email_account` | `emailAccount` |  |
| `email_deleted` | `emailDeleted` | Huella de los correos eliminados. |
| `email_message` | `emailMessage` |  |
| `email_template` | `emailTemplate` | Plantilla HTML reutilizable. |
| `expediente` | `expediente` |  |
| `expediente_documento` | `expedienteDocumento` |  |
| `expediente_folder` | `expedienteFolder` | Carpetas y subcarpetas vacías o con documentos dentro de un expediente. |
| `expense` | `expense` |  |
| `experiment` | `experiment` | Experimentos A/B. |
| `experiment_observation` | `experimentObservation` | Observaciones diarias de un experimento por variante. |
| `experiment_variant` | `experimentVariant` | Variantes de un experimento (A/B). |
| `file_transfer_daily` | `fileTransferDaily` | Archivos entregados por día. |
| `financial_goal` | `financialGoal` | Objetivos financieros manuales por organización. |
| `flyer_template` | `flyerTemplate` | Plantillas de volante del negocio. |
| `free_flyer` | `freeFlyer` | Hoja de volantes de diseño libre (sección Volantes). |
| `global_channel` | `globalChannel` | Sitio externo conectado al inventario de TODOS los negocios (0145). |
| `global_channel_click` | `globalChannelClick` | Toques por artículo en el sitio. |
| `global_channel_event` | `globalChannelEvent` | Bitácora del canal. |
| `global_channel_rule` | `globalChannelRule` | Selección del canal. |
| `google_ads_metric` | `googleAdsMetric` | Google Ads métricas. |
| `google_app_config` | `googleAppConfig` | La app de Google Cloud de la INSTANCIA. |
| `google_business_credentials` | `googleBusinessCredentials` | Credenciales de la app OAuth de Google Cloud del negocio, con scope `business.manage`. |
| `google_business_location` | `googleBusinessLocation` | Ubicaciones (locales) del negocio en Google Business Profile. |
| `google_business_review` | `googleBusinessReview` | Reseñas públicas. |
| `google_connection` | `googleConnection` | Cuenta de Google autorizada por un negocio (migración 0175). |
| `google_conversion` | `googleConversion` | Venta o prospecto calificado que se le devuelve a Google Ads (migración 0201). |
| `google_credentials` | `googleCredentials` |  |
| `google_oauth_state` | `googleOauthState` | Estado pendiente de un flujo OAuth de Google (un solo uso, ~10 minutos). |
| `google_service_link` | `googleServiceLink` | Qué cuenta y qué propiedad usa cada servicio de Google en un negocio. |
| `inbound_webhook_event` | `inboundWebhookEvent` | Durable inbox for authenticated provider webhooks. |
| `instagram_credentials` | `instagramCredentials` |  |
| `instance_admin_audit` | `instanceAdminAudit` | Trazabilidad de acciones del operador sobre OTROS negocios de la instancia (alta, cambio de contraseña, borrado). |
| `integration` | `integration` |  |
| `intel_credentials` | `intelCredentials` | Credenciales del módulo de inteligencia. |
| `intel_geo_snapshot` | `intelGeoSnapshot` | Conteo de establecimientos DENUE por estado y día (competencia por geografía). |
| `intel_gt_region` | `intelGtRegion` | Interés por subregión (estado) de Google Trends, índice 0–100. |
| `intel_gt_related` | `intelGtRelated` | Temas y consultas relacionados de Google Trends. |
| `intel_gt_snapshot` | `intelGtSnapshot` | Snapshot diario de Google Trends por término (índice 0–100, escala GT). |
| `intel_gt_trending` | `intelGtTrending` | «Tendencias actuales» de Google Trends (búsquedas en tendencia, no la comparación de términos). |
| `intel_job` | `intelJob` | Job asíncrono de las ingestas INTEL (todos los nichos, un término, mapa DENUE). |
| `intel_search_log` | `intelSearchLog` | Historial de búsquedas del motor (UX + métrica de uso del módulo). |
| `intel_snapshot` | `intelSnapshot` | Snapshot diario por término. |
| `intel_term` | `intelTerm` | Término/nicho monitoreado. |
| `intel_video` | `intelVideo` | Videos coincidentes capturados por ingest (muestra cruda del snapshot). |
| `invitation` | `invitation` |  |
| `kb_entry` | `kbEntry` |  |
| `landing_advisor` | `landingAdvisor` | Enlace del catálogo web de cada persona del equipo, y el WhatsApp que abre. |
| `landing_stat` | `landingStat` | Visitas del catálogo web sumadas por día. |
| `landing_theme` | `landingTheme` | Temas de landing versionados por organización (CSS + slots, sin JS propio). |
| `lead` | `lead` |  |
| `lead_stage_event` | `leadStageEvent` |  |
| `loss_reason` | `lossReasonCatalog` | Catálogo normalizado de motivos de pérdida (configurable). |
| `marketplace_credentials` | `marketplaceCredentials` | Credenciales OAuth de Mercado Libre (canal `mercado_libre`, mensajería post-venta). |
| `marketplace_order` | `marketplaceOrder` | Ventas de marketplace (Mercado Libre) registradas manualmente. |
| `mcp_access_token` | `mcpAccessToken` |  |
| `mcp_action_audit` | `mcpActionAudit` | Trazabilidad de cada llamada MCP, sin textos de mensajes ni datos de clientes. |
| `mcp_authorization_code` | `mcpAuthorizationCode` |  |
| `mcp_oauth_client` | `mcpOauthClient` |  |
| `mcp_personal_token` | `mcpPersonalToken` | Token que cada persona crea en «Mi cuenta» para asistentes sin OAuth. |
| `mcp_refresh_token` | `mcpRefreshToken` | Renueva el acceso de una conexión OAuth sin volver a pedir permiso. |
| `mcp_sent_message` | `mcpSentMessage` | Mensajes que un asistente mandó. |
| `media_asset` | `mediaAsset` |  |
| `member` | `member` |  |
| `message` | `message` |  |
| `messenger_credentials` | `messengerCredentials` |  |
| `meta_credentials` | `metaCredentials` |  |
| `meta_form_lead` | `metaFormLead` | Un envío de un formulario instantáneo de Meta. |
| `meta_lead_event` | `metaLeadEvent` | Avance de un prospecto que se le reporta a Meta. |
| `notification` | `notification` | Aviso de una persona. |
| `notification_delivery` | `notificationDelivery` | Cola e historial de envíos, uno por canal. |
| `notification_group` | `notificationGroup` |  |
| `notification_group_member` | `notificationGroupMember` |  |
| `notification_preference` | `notificationPreference` |  |
| `offer` | `offer` | Ofertas comerciales (descuentos, promociones) con vigencia. |
| `offered_slot` | `offeredSlot` |  |
| `organization` | `organization` |  |
| `outbound_delivery` | `outboundDelivery` |  |
| `outbound_webhook` | `outboundWebhook` |  |
| `payment` | `payment` |  |
| `pipeline` | `pipeline` |  |
| `pipeline_stage` | `pipelineStage` |  |
| `product_cost_line` | `productCostLine` | Un insumo de la receta de un producto (migración 0090). |
| `product_flyer` | `productFlyer` | Volante guardado de una propiedad. |
| `product_image` | `productImage` | Foto de un producto del catálogo. |
| `project` | `project` |  |
| `project_budget` | `projectBudget` |  |
| `project_client_note` | `projectClientNote` | Notas y dudas que el cliente deja en la liga del avance. |
| `project_delivery` | `projectDelivery` |  |
| `project_item` | `projectItem` | Productos / servicios entregados en el expediente. |
| `project_quote` | `projectQuote` | Cotizaciones vinculadas a un proyecto (tabla puente del ciclo comercial). |
| `project_share` | `projectShare` | Liga del avance que se manda al cliente (migración 0187). |
| `project_stage` | `projectStage` |  |
| `project_stage_event` | `projectStageEvent` |  |
| `project_step` | `projectStep` | Pasos del expediente. |
| `project_subtask` | `projectSubtask` | Control de proyectos (migración 0170). |
| `project_survey` | `projectSurvey` |  |
| `project_task` | `projectTask` |  |
| `project_task_dependency` | `projectTaskDependency` |  |
| `project_template` | `projectTemplate` | Proceso de proyecto configurable por negocio. |
| `project_time_entry` | `projectTimeEntry` |  |
| `property_submission` | `propertySubmission` | Propiedad que alguien de fuera mandó desde la landing. |
| `prospect_dismissal` | `prospectDismissal` | Un prospecto descartado. |
| `push_device` | `pushDevice` | Navegador donde una persona recibe avisos. |
| `push_key` | `pushKey` | Clave con la que el CRM firma sus avisos ante Apple y Google. |
| `qualification_criteria` | `qualificationCriteria` | Criterios de calificación configurables por organización. |
| `quote` | `quote` |  |
| `quote_event` | `quoteEvent` |  |
| `quote_item` | `quoteItem` |  |
| `rate_limit_bucket` | `rateLimitBucket` | Bucket atómico de rate limit compartido entre réplicas del monolito. |
| `reminder` | `reminder` | Recordatorios (migración 0186). |
| `rental_contract` | `rentalContract` |  |
| `saas_backup_config` | `saasBackupConfig` | Configuración cifrada de respaldos externos de la instancia (Drive + Sheets). |
| `saas_backup_job` | `saasBackupJob` | Durable queue for manual/daily backups and isolated restore tests. |
| `saas_backup_run` | `saasBackupRun` | Historial verificable de cada respaldo cifrado y su prueba de restauración. |
| `saas_payment` | `saasPayment` |  |
| `saas_plan` | `saasPlan` | Panel SaaS (migración 0178). |
| `saas_subscription` | `saasSubscription` |  |
| `service_cost` | `serviceCost` | Costo de prestación por servicio/producto, con vigencia. |
| `service_order` | `serviceOrder` | Orden de servicio. |
| `service_order_event` | `serviceOrderEvent` | Bitácora de estados de la orden de servicio (trazabilidad sin borrar historial). |
| `session` | `session` |  |
| `short_link` | `shortLink` | Enlace corto y público del catálogo (`dominio/nombre`). |
| `social_comment` | `socialComment` | Comentarios públicos de publicaciones (Instagram / Facebook / TikTok), sincronizados por el poller de `comments`. |
| `social_post` | `socialPost` | Publicaciones en Facebook e Instagram (migración 0190). |
| `spreadsheet` | `spreadsheet` | Archivo del módulo Hojas de cálculo. |
| `stored_file` | `storedFile` | Registro de archivos (migración 0195). |
| `supplier` | `supplier` |  |
| `supplier_service` | `supplierService` | Catálogo de servicios vendidos por proveedor; distinto del costo incurrido. |
| `sync_state` | `syncState` | Estado de sincronización por proveedor de integración. |
| `tiktok_credentials` | `tiktokCredentials` |  |
| `user` | `user` |  |
| `verification` | `verification` |  |
| `voice_transcription` | `voiceTranscription` | Cola durable de transcripción de notas de voz. |
| `waha_credentials` | `wahaCredentials` |  |
| `watsi_conversation` | `copilotConversation` | Copiloto — conversaciones del copiloto interno de métricas. |
| `watsi_message` | `copilotMessage` | Copiloto — mensajes del copiloto. |
| `whatsapp_zernio` | `whatsappZernio` |  |
| `zoom_credentials` | `zoomCredentials` |  |

## Procesos de fondo

Arrancan con la aplicación desde `src/instrumentation.ts`.

- worker IA
- worker de notas de voz
- worker de webhooks
- worker de webhooks de salida
- worker de automatizaciones
- worker de campañas
- worker de Google Business
- worker de Meta Ads
- formularios de Meta
- públicos de Meta
- reparto de prospectos
- worker de comentarios
- worker de Mercado Libre
- worker de correo
- worker de agenda
- worker de notificaciones
- visita propia
- purga de respaldos de limpieza
- medidor de memoria
- registro de archivos
- limpieza de contadores de límite
- reportes por correo
- salud de clientes
- publicaciones en redes
- purga del registro de actividad
- mantenimiento MCP
- worker de respaldos SaaS

## Variables de entorno

La guía de cada una está en `.env.example`. Los valores reales nunca se escriben en el repositorio.

| Variable | Obligatoria |
| --- | --- |
| `AGENDA` | No |
| `AI_BACKUP_BASE_URL` | No |
| `ALERT_5XX_PERCENT` | No |
| `ALERT_EVENT_LOOP_MS` | No |
| `ALERT_HEAP_GROWTH_MB_HOUR` | No |
| `ALERT_P95_MS` | No |
| `ALERT_RSS_MB` | No |
| `ALLOW_SIGNUP` | No |
| `APP_BASE_URL` | Sí |
| `APP_IMAGE` | No |
| `ATRIBUCION` | No |
| `AUDIT_LOG` | No |
| `AUDIT_RETENTION_DAYS` | No |
| `AUTH_SMTP_FROM` | No |
| `AUTH_SMTP_HOST` | No |
| `AUTH_SMTP_PASSWORD` | No |
| `AUTH_SMTP_PORT` | No |
| `AUTH_SMTP_USER` | No |
| `BETTER_AUTH_SECRET` | Sí |
| `BOT_API_KEY` | No |
| `CHANNELS` | No |
| `DATABASE_URL` | Sí |
| `DB_PREPARE` | No |
| `DB_STATEMENT_TIMEOUT_MS` | No |
| `DEVICE_CACHE` | No |
| `DOMAIN` | No |
| `ENCRYPTION_KEY` | Sí |
| `FUNCIONES_NUEVAS` | No |
| `GLOBAL_CHANNEL` | No |
| `GOOGLE_ACCOUNTS_BASE_URL` | No |
| `GOOGLE_BUSINESS` | No |
| `GOOGLE_CAL_BASE_URL` | No |
| `GOOGLE_DRIVE_BASE_URL` | No |
| `GOOGLE_OAUTH_BASE_URL` | No |
| `GOOGLE_SHEETS_BASE_URL` | No |
| `IG_GRAPH_BASE_URL` | No |
| `INTEL` | No |
| `KEEP_AWAKE` | No |
| `LEGAL_PAGES` | No |
| `MAIL_TRUSTED_HOSTS` | No |
| `MCP_ADMIN_ENABLED` | No |
| `MCP_ALLOWED_CLIENT_IDS` | No |
| `MCP_ALLOWED_ORIGINS` | No |
| `MCP_ALLOWED_REDIRECT_URIS` | No |
| `MCP_AUDIT_RETENTION_DAYS` | No |
| `MCP_AUTH_BASE_URL` | No |
| `MCP_DCR_ALLOWED_HOSTS` | No |
| `MCP_DCR_ENABLED` | No |
| `MCP_DELETE_ENABLED` | No |
| `MCP_ENABLED` | No |
| `MCP_MAINTENANCE_ENABLED` | No |
| `MCP_OAUTH_ISSUER` | No |
| `MCP_RATE_LIMIT_PER_MINUTE` | No |
| `MCP_RESOURCE_URL` | No |
| `MCP_SEND_ENABLED` | No |
| `MCP_WRITE_ENABLED` | No |
| `MEDIA_DIR` | No |
| `META_APP_SECRET` | No |
| `META_GRAPH_API_VERSION` | No |
| `META_GRAPH_BASE_URL` | No |
| `META_WEBHOOK_VERIFY_TOKEN` | Sí |
| `NODE_ENV` | No |
| `NOTIFICATIONS` | No |
| `OPENROUTER_API_TOKEN` | No |
| `OPENROUTER_BASE_URL` | No |
| `OPENROUTER_FALLBACK_MODEL` | No |
| `OPENROUTER_JUDGE_MODEL` | No |
| `OPENROUTER_MODEL` | No |
| `OSV_BASE_URL` | No |
| `PERF_SAMPLE_RATE` | No |
| `POSTGRES_PASSWORD` | No |
| `PRODUCT_IMAGE_MAX_BYTES_MB` | No |
| `PRODUCT_IMAGE_MAX_PER_PRODUCT` | No |
| `REQUIRE_META_SIGNATURE` | No |
| `TRANSCRIPTION` | No |
| `TRANSCRIPTION_API_KEY` | No |
| `TRANSCRIPTION_BASE_URL` | No |
| `TRANSCRIPTION_LANGUAGE` | No |
| `TRANSCRIPTION_MODEL` | No |
| `TRANSCRIPTION_PROVIDER` | No |
| `TRUSTED_ORIGINS` | No |
| `TRUST_PROXY_HEADERS` | No |
| `WAHA_API_KEY` | No |
| `WAHA_BASE_URL` | No |
| `WAHA_TRUSTED_HOSTS` | No |
| `WA_MOCK_ENABLED` | No |
| `WEBHOOK_TRUSTED_HOSTS` | No |
| `WHATSAPP_ZERNIO_ENABLED` | No |
| `ZERNIO_BASE_URL` | No |
| `ZOOM_BASE_URL` | No |
| `ZOOM_OAUTH_BASE_URL` | No |
