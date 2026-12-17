# Auditoría tecnológica — estado actual del repositorio

> **Alcance original:** lectura estática del snapshot `origin/main`, commit `f6a87c9` (checkout local en `feat/crm-roadmap`, 15 dic 2026). No se leyeron archivos `.env`, secretos ni datos de clientes; no se instalaron dependencias ni se ejecutó la aplicación. La presencia de un adaptador o una credencial declarada no demuestra que una instancia productiva tenga conexión válida.
> **Actualización 2026-12-15:** el árbol de trabajo ya no coincide con `f6a87c9`: añade tenant/permisos centralizados, vault, auditoría, shared kernel y módulo contacts parcial. Esta página sigue siendo la auditoría base; el estado vigente está en `docs/PROGRESS.md`.

## Resumen

CRM Lumark / Zorro Tech es una aplicación web **monolítica**: Next.js App Router sirve la UI, la API REST, OAuth/MCP y los procesos de fondo Node.js. React y TypeScript se ejecutan junto a PostgreSQL; Drizzle es el ORM y Better Auth gestiona sesiones y organizaciones. Las integraciones externas se implementan detrás de adaptadores y, en varios casos, de banderas por despliegue.

El estado del código se clasifica aquí así:

| Estado | Criterio |
|---|---|
| Implementado en código | Hay rutas, servicios y persistencia o llamadas al proveedor identificables. No implica que las credenciales productivas sean válidas. |
| Condicional / no verificado en runtime | Depende de flags, credenciales por organización o servicios externos; esta auditoría estática no los probó. |
| Parcial | Hay UI/API o modelo de datos, pero falta una pieza del flujo automático. |
| Incompleto / no cableado | Hay un TODO explícito o código/dependencias que no se inician en el proceso normal. |
| Simulado | Los datos o interlocutores son deterministas de prueba; no representan a un proveedor o cliente real. |

## Stack y dependencias

Las versiones de `package.json` son rangos declarados; `pnpm-lock.yaml` fija las resoluciones instalables. La copia adicional de `package-lock.json` no es el lockfile normativo del proyecto.

| Componente | Declaración del repositorio |
|---|---|
| Node.js | `engines.node >=20`; imagen Docker y CI usan Node 22. |
| Gestor de paquetes | `pnpm@11.5.0` (`packageManager`). |
| Web / servidor | Next.js `^15.5.29`, App Router, salida `standalone` en Linux. |
| UI | React y React DOM `^19.2.7`; TypeScript `^5.9.3`, configuración estricta; Tailwind CSS `^3.4.19`. |
| Persistencia | PostgreSQL; `postgres` (postgres.js) `^3.4.9` + Drizzle ORM `^0.45.4`; `drizzle-kit ^0.31.11`. |
| Validación / auth | Zod `^4.6.7`; Better Auth `^1.7.30` con plugin `organization`. |
| Proveedor IA / MCP | `@modelcontextprotocol/sdk ^1.32.2`; adaptador HTTP OpenAI-compatible propio. |
| Correo | `imapflow ^1.7.8`, `mailparser ^3.9.26`, `nodemailer ^10.1.4`. |
| Archivos / presentación | `pdf-lib ^1.17.1`, `@resvg/resvg-js ^2.6.2`, `read-excel-file 9.3.12`, `recharts ^2.15.4`, `lucide-react ^0.469.0`. |
| Interacción UI / utilidades | `@dnd-kit/core ^6.3.1`, `@hello-pangea/dnd ^18.0.1`, `date-fns ^4.4.0`, `nanoid ^5.1.16`, `clsx ^2.1.1`, `class-variance-authority ^0.7.1`, `tailwind-merge ^2.6.1`. |
| Pruebas / build / lint (dev) | Vitest `^4.1.11`, Vite `^6.4.4`, Playwright `^1.61.1`, esbuild `^0.25.12`, ESLint `^9.39.4`, `eslint-config-next ^15.5.20`, `@next/eslint-plugin-next ^15.5.20`, `eslint-plugin-react-hooks ^5.2.0`, PostCSS `^8.5.35`, Autoprefixer `^10.5.2`, `tailwindcss-animate ^1.0.7`, `fflate 0.8.3`; tipos Node `^22.20.1`, React `^19.2.17` y React DOM `^19.2.3`. |
| Temporal | SDK de cliente, worker, workflow y activity `^1.24.0`; ver la sección de piezas incompletas: el worker Temporal no forma parte del arranque normal. |

Licencia declarada: MIT. `package.json` identifica la aplicación como `zorro-tech-crm`, versión `1.8.0`.

## Estructura

| Ruta | Responsabilidad observada |
|---|---|
| `src/app/` | App Router: grupos `(auth)` y `(app)`, páginas de producto, handlers en `api/`, webchat embebido, MCP, OAuth y páginas de error/layout. |
| `src/components/` | UI organizada por dominio: inbox, contactos, pipeline, agenda, cotizador, catálogo, proyectos, finanzas, correo, campañas, ajustes, etc.; `ui/` contiene primitivos comunes. |
| `src/server/` | Casos de uso y conectores de servidor por dominio: `inbox`, `ai`, `webhooks`, `agenda`, `quotes`, `projects`, `finances`, `email`, `intel`, `mcp`, entre otros. |
| `src/lib/` | Infraestructura compartida: auth, `db/`, esquemas, contratos, cifrado, env, utilidades, tipos y clientes. |
| `drizzle/` | DDL SQL versionado y `meta/_journal.json`; la última entrada observada en la auditoría era `0133_product_image_ficha_variant`. El trabajo posterior añadió `0134_business_audit_log.sql` (sin aplicar a BD real) y `0135_catalog_product_estado_borrador.sql` (R-12). |
| `scripts/` | Migraciones/guardias, seeds, herramientas y guiones E2E. |
| `tests/unit/`, `tests/e2e/` | Pruebas unitarias y especificaciones/guiones de comportamiento. CI ejecuta Vitest; los E2E se conducen con Playwright y servicios mock locales. |
| `public/` | Recursos estáticos, incluido `public/plugin/lumark-connect.zip`. |
| `docs/` | Guías y documentación histórica. `docs/auditoria-funcional.md` declara como base `5ce91e2`; `docs/architecture-map/README.md` describe un snapshot de código `7a18f17`. Esos dos documentos no son el estado actual de `f6a87c9`. |

La superficie de dominio incluye CRM/inbox, contactos, pipeline/oportunidades, ofertas/cotizaciones, proyectos/tareas/órdenes de servicio, inventario/catálogo, finanzas/deudas, contratos/expedientes, proveedores/sucursales, automatizaciones/campañas, agenda, correo, segmentos, inteligencia de mercado y herramientas de laboratorio.

## Datos, multi-tenancy y archivos

- PostgreSQL es la base operativa y Better Auth usa el adaptador Drizzle. El esquema principal está centralizado en `src/lib/db/schema.ts`; hay migraciones acumulativas en `drizzle/` y algunas guardias idempotentes de esquema para compatibilidad de runtime.
- `src/lib/db/index.ts` conserva un cliente postgres.js por proceso, pool de hasta 5 conexiones, timeout de conexión de 10 s e idle timeout de 20 s.
- El modelo es multi-tenant por organización. Las tablas de dominio incluyen `organization_id`; `src/lib/db/tenant.ts::scoped()` exige un `organizationId` no vacío y compone el filtro de tenant.
- La recepción durable de webhooks, turnos IA y ejecuciones de automatización/campaña se persiste en PostgreSQL. No hay Redis ni una cola externa como requisito del flujo normal.
- Secretos/cuentas de proveedores por organización se cifran con AES-256-GCM mediante `ENCRYPTION_KEY` y se guardan como cipher/IV/tag en PostgreSQL. La llave global de cifrado no debe rotarse sin migrar/re-cifrar esas filas.
- Archivos de medios usan filesystem local (`MEDIA_DIR`, en Compose `/data/media`) montado como volumen persistente; no se encontró un backend S3/R2 como dependencia del núcleo.
- `GET /api/health` ejecuta `select 1` en PostgreSQL y devuelve versión/commit y estado de verificación de firma Meta; no es un healthcheck de cada proveedor externo.

## Autenticación y autorización

- Better Auth habilita email/contraseña y plugin `organization`; sesión, usuario, membresía, invitaciones y verificaciones se almacenan mediante Drizzle.
- `src/lib/api.ts` centraliza wrappers: `withAuth` requiere sesión; `withPermission` aplica permisos; `withOwner` limita funciones de administración al rol owner. Los handlers validan bodies con Zod (`parseBody` o schemas locales). El trabajo posterior añadió `src/lib/tenant/request-context.ts::withBusinessContext` y `src/lib/auth/resource-access.ts` para empresa activa, propiedad del recurso y ámbito de permisos.
- El signup público puede cerrarse tras la primera organización; `ALLOW_SIGNUP` lo habilita explícitamente. La organización no se crea libremente por cualquier usuario autenticado: `allowUserToCreateOrganization` se restringe al operador de instancia.
- Login/registro tienen rate limit distribuido; existe opción `TRUST_PROXY_HEADERS` para confiar en cabeceras de IP solo si el proxy es confiable. CORS/trusted origins pueden ampliarse con `TRUSTED_ORIGINS`.
- Roles, permisos finos y restricciones de asignación viven en `src/lib/auth/`; hay superficies de owner-only para credenciales/administración.
- API de cerebro externo `/api/bot/*`: usa `X-API-Key` contra `BOT_API_KEY`, comparación en tiempo constante y responde 401 si falta. La clave es por instancia; el handler rehúsa inferir el tenant cuando hay más de una organización.
- MCP tiene OAuth propio (`/oauth/authorize`, `/oauth/token`, opcional `/oauth/register`) y Bearer tokens; tiers write/delete/send/admin requieren flags además de scopes/rol.

## APIs, realtime y webhooks

1. **API REST de Next:** handlers bajo `src/app/api/`, agrupados por dominio (auth, contacts, inbox/messages, pipeline, catalog, quotes, projects/tasks, finances, bookings/calendar, email, analytics, integrations, admin, etc.). `withAuth` añade `x-correlation-id` y registra errores sin devolver stack al cliente.
2. **Webhooks entrantes:** rutas WAHA, Zernio y Meta reciben eventos; el proveedor/tenant se valida, y las entregas persistibles entran a `inbound_webhook_event` con clave idempotente, lease, backoff y límite de intentos. El worker los normaliza y despacha a inbox/AI. La disponibilidad depende de la cuenta y del webhook configurado en el proveedor.
3. **Webhooks de salida:** configuración por organización; POST JSON firmado con HMAC-SHA256 opcional, SSRF/URL validation, auditoría de cada entrega y hasta 3 reintentos. Se ejecuta desde el proceso de la app; hosts internos se permiten solo con lista de confianza explícita.
4. **Server-Sent Events:** `/api/events` autentica sesión y publica eventos de la organización con heartbeat de 25 s; el cliente hace catch-up por refetch. El bus es memoria local del proceso, no un broker compartido entre réplicas, por lo que no debe asumirse fan-out distribuido entre instancias.
5. **MCP:** `/mcp` expone Streamable HTTP sin estado de sesión en memoria; cada POST crea servidor/transport y resuelve principal OAuth. Catálogo/acciones está en `src/server/mcp/`; las mutaciones están separadas por permisos y quedan auditadas.
6. **Lumark Connect:** `/api/connect/v1/` ofrece integraciones, inventario, reportes y registro/entrega de webhooks para el plugin WordPress incluido. El código está presente; la prueba multiinstancia contra dos organizaciones/sites aparece pendiente en `docs/PENDIENTES.md`.
7. **Webchat público:** `/embed/webchat`, `/api/webchat/[publicKey]` y `/messages` usan clave pública y origen permitido; la persistencia es del CRM, sin servicio SaaS de chat.

## Integraciones externas

| Servicio/proveedor | Uso en el código | Estado tecnológico |
|---|---|---|
| WhatsApp Cloud / Meta Graph | Webhooks y mensajes/media; tokens y firma Meta; versión Graph configurable. | Adaptador presente; requiere configuración/cuenta Meta. No se verificó en vivo. |
| WAHA | API HTTP autohospedada para sesión/QR, lectura/envío, typing y media; URL validada y key. Webhook entrante bajo token. | Implementado como conector configurable; no se distribuye WAHA en este repositorio. |
| Zernio | API unificada para cuentas de WhatsApp, Instagram, Messenger y TikTok; envío, media, webhooks con HMAC. | Implementado; cuenta/token por organización y `WHATSAPP_ZERNIO_ENABLED=true` requeridos para WhatsApp Zernio. |
| Instagram / Messenger / comentarios | Zernio y rutas Graph de Meta para envío/sincronización según cuenta/canal. | Condicional a canal habilitado, credenciales y permisos Meta/Zernio. |
| TikTok | Webhook/poller y envío por Zernio. | Condicional a `CHANNELS` y cuenta Business conectada a Zernio. |
| Mercado Libre | OAuth refresh, lectura de mensajes postventa, packs y respuesta; poller cada 3 min. | Adaptador/poller implementados; credenciales de vendedor y canal habilitado requeridos. |
| Google Business Profile | OAuth/API de reseñas y respuestas; poller cada 5 min. | Implementado y condicionado por `GOOGLE_BUSINESS`; las credenciales por negocio y el acceso real no se verificaron. |
| Google Calendar / Meet | OAuth, crear/actualizar/eliminar eventos, importar cambios, enlaces Meet, sincronización por poller. | Conector implementado, pero la superficie depende de `AGENDA`; no se verificó OAuth/runtime. |
| Zoom | Conector de reuniones usado por agenda para links. | Opcional; requiere credenciales por organización y agenda activada. |
| Meta Ads / Insights | Graph Insights por cuenta/campaña, normalización de gasto/clics/conversiones/video; poller en proceso cada 15 min persiste `campaign_insight` para organizaciones con credenciales. | Implementado; credenciales/permisos externos, sin bandera `ATRIBUCION`. |
| Meta Conversions API / atribución | Captura de referral/UTM, first/last touch y reporte de conversiones a Meta. | Código implementado y condicionado por `ATRIBUCION`; credenciales/permisos externos. |
| Google Analytics 4 | Prueba y consulta de GA4 Data API con credenciales de service account. | Código de lectura presente; requiere propiedad y service account. |
| Google Ads | Prueba de acceso OAuth/Developer Token a cuentas y endpoints CRM GET/POST para almacenar métricas. | **Parcial:** no se encontró sincronizador que consulte campañas/metrics de Google Ads; el POST de métricas acepta datos aportados por otro productor. |
| Correo SMTP/IMAP | Nodemailer envía; ImapFlow sincroniza; mailparser analiza; poller de cuentas y adjuntos en medios locales. | Implementado por cuenta y organización. SMTP de verificación Better Auth es aparte y opcional. |
| Inteligencia de mercado | YouTube Data API, SerpApi, Apify, DENUE/INEGI y Google Trends; ingestas/polls y normalización interna. | Módulo `INTEL`; necesita bandera/keys para fuentes privadas. Resultados dependen de cobertura/ventanas de cada fuente. |
| LLM OpenAI-compatible | Adaptador propio con URL base configurable; ejemplo y Compose apuntan a Groq (`api.groq.com/openai`), aunque variables conservan nombre `OPENROUTER_*`. Clave global de fallback o clave por organización cifrada; Zod para salida JSON, reintentos/backoff y timeout. | Agente/Copiloto/Laboratorio usan proveedor real cuando se configura; sin token se degradan como no configurados. No se verificó el proveedor desde esta auditoría. |
| Transcripción | Adaptador OpenAI-compatible con provider `cloud` o `self-hosted` y URL/model/key. | Apagada sin `TRANSCRIPTION`; la variante self-hosted requiere un servicio externo compatible que no está en Compose. |
| Webhooks del negocio | Destinos HTTPS de clientes, HMAC y eventos CRM. | Implementado, el receptor es externo y su éxito no lo controla el CRM. |

## Procesos de fondo y operación

`src/instrumentation.ts` corre en runtime Node: aplica migraciones y, en forma best-effort, arranca workers de turnos IA, recepción de webhooks, automatizaciones, campañas, Google Business, Meta Ads, comentarios, Mercado Libre, correo, agenda, limpieza de respaldos y mantenimiento MCP. La mayoría son timers/pollers dentro del mismo proceso de Next y reclaman trabajo de PostgreSQL; no hay un servicio de cola separado requerido.

Las migraciones corren al inicio, tanto en `scripts/migrate.mjs`/`package.json:start` como en el hook de instrumentación. El script de migración comprueba el journal/SQL, reintenta si Postgres no está listo y reconcilia el ledger por hash. `scripts/check-migrations.mjs`/`pnpm db:guard` sirve de gate previo.

### Despliegue declarado

- **Docker:** Dockerfile multi-stage sobre `node:22-alpine`, build Next `standalone`, runtime sin root, imagen reducida y healthcheck a `/api/health`. `docker-compose.yml` levanta app, PostgreSQL 16 y Caddy 2 con HTTPS automático; Postgres/media/Caddy usan volúmenes. Es el despliegue self-hosted descrito por Compose.
- **CI:** `.github/workflows/ci.yml` corre en PR y push a `main`, matriz `default`/`completo`, con `db:guard`, typecheck, lint, Vitest y build usando Node 22 y lockfile congelado.
- **Publicación de imagen:** `.github/workflows/docker.yml` al push a `main` construye y publica `ghostbreakfast69/lumark-crm` a Docker Hub con tags SHA, `latest` y timestamp. El propio workflow indica que **no despliega**; actualizar el servidor/Compose es un paso separado.
- **Node administrado:** `package.json:start` aplica migraciones y ejecuta `next start`; el hook de instrumentación vuelve a asegurar migraciones para hosts que arrancan el standalone directamente. La documentación anterior menciona Hostinger, pero el repo auditado no prueba qué build ejecuta actualmente un servicio productivo.
- `next.config.ts` habilita `standalone` salvo Windows, fija headers de seguridad y traza recursos de migración/media.

## Mecanismos de IA y elementos simulados

### IA de producto implementada

- `src/server/ai/pipeline.ts` procesa turnos de conversación y puede ejecutar acciones del CRM con políticas por canal, handoff y datos de contexto.
- `src/server/ai/queue.ts` guarda turnos en PostgreSQL, deduplica por mensaje, reclama leases y recupera tareas tras reinicio; es un worker in-process, no Temporal.
- `src/lib/ai/index.ts` es la frontera HTTP LLM: chat completions compatible, parseo robusto de JSON, validación Zod, reintentos y retorno tipado de errores.
- El Copiloto lee contexto del negocio y tiene su propia configuración/superficie; el Laboratorio ejecuta el agente real y persiste corridas/resultados.

### Simulado o exclusivo de pruebas

- `/api/dev/*` contiene mocks de WhatsApp, IA, sink de webhooks y estado de conectores. `devGuard` devuelve 404 en producción; los mocks requieren configuración explícita y no sustituyen a Meta/WAHA/Groq.
- Las personas del Laboratorio (`src/server/lab/personas.ts`) son conversaciones cliente **guionadas y sintéticas**; quien responde es el pipeline real del agente. Sus resultados no son datos de clientes ni una conversación real.
- E2E usa `wa-mock`, `ai-mock`, Postgres aislado y opcionalmente navegador; su éxito solo valida ese entorno simulado.
- Seeds de demo son una función explícita de desarrollo/datos de prueba, no un proveedor externo.

### Incompleto o no cableado identificado

1. **Vinculación de correo entrante a contactos:** `src/server/email/service.ts` deja `contactId: null` y contiene un TODO explícito para asociar por remitente cuando el esquema tenga campo de correo. El correo se sincroniza, pero esa relación no queda automatizada.
2. **Importación de métricas de Google Ads:** se prueba OAuth y se pueden persistir/consultar filas de `googleAdsMetric`, pero no se halló un job/lector de Google Ads que las importe automáticamente.
3. **Temporal:** hay paquetes, cliente/worker/activity bajo `src/server/temporal/`, pero no se arranca un Temporal worker ni se conecta `automation-queue` a Temporal en `instrumentation.ts`; automatizaciones ejecutan la activity directamente desde la cola PostgreSQL. Debe considerarse scaffolding no activo.
4. **Conectores habilitables:** Calendar/Zoom, Google Business, atribución, inteligencia y canales dependen de flags y configuración externa. El código fuente presente no prueba que estén autorizados o funcionando en la instancia objetivo.
5. **Lumark Connect multiinstancia:** el plugin/API están en el repo, pero `docs/PENDIENTES.md` deja pendiente validar dos organizaciones CRM y dos sitios WordPress aislados.

No se encontró evidencia para declarar fallas de producción ni se ejecutaron pruebas de integración contra proveedores en esta auditoría. Los puntos anteriores describen límites demostrables en el wiring/código, no la validez de credenciales de una instalación.

## Variables de entorno

Las fuentes de referencia son `.env.example`, `src/lib/env.ts` y el `environment:` explícito de `docker-compose.yml`. No se lee ni documenta ningún valor del `.env` local. Los nombres y controles principales son:

| Grupo | Variables principales | Uso |
|---|---|---|
| App/infraestructura | `APP_BASE_URL`, `DOMAIN`, `APP_IMAGE`, `DATABASE_URL`, `POSTGRES_PASSWORD`, `MEDIA_DIR`, `MIGRATIONS_DIR`, `NODE_OPTIONS`, `PORT`, `HOSTNAME` | Origen público, Compose, PostgreSQL, archivos locales y arranque/recursos. `MIGRATIONS_DIR` se usa por el runner de migraciones; `APP_IMAGE`/`DOMAIN` son de Compose. |
| Seguridad/auth | `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`, `META_WEBHOOK_VERIFY_TOKEN`, `META_APP_SECRET`, `REQUIRE_META_SIGNATURE`, `TRUSTED_ORIGINS`, `TRUST_PROXY_HEADERS`, `ALLOW_SIGNUP` | Sesión, cifrado AES-256-GCM, comprobación de webhook, allowlist de orígenes, IP proxy y registro. |
| Meta/WhatsApp | `META_GRAPH_API_VERSION`, `META_GRAPH_BASE_URL`, `WAHA_BASE_URL`, `WAHA_API_KEY`, `WAHA_TRUSTED_HOSTS`, `WEBHOOK_TRUSTED_HOSTS`, `WHATSAPP_ZERNIO_ENABLED`, `ZERNIO_BASE_URL`, `CHANNELS` | Adaptadores/canales; la mayor parte de secretos de cuenta se carga desde Configuración y se cifra en DB. |
| IA | `OPENROUTER_API_TOKEN`, `OPENROUTER_BASE_URL`, `OPENROUTER_MODEL`, `OPENROUTER_JUDGE_MODEL`, `BOT_API_KEY`, `AGENT_COALESCE_MS` | Proveedor LLM, modelo/juez, API de bot externo y agrupación de mensajes. |
| Módulos | `AGENDA`, `GOOGLE_BUSINESS`, `ATRIBUCION`, `INTEL`, `TRANSCRIPTION`, `TRANSCRIPTION_PROVIDER`, `TRANSCRIPTION_BASE_URL`, `TRANSCRIPTION_MODEL`, `TRANSCRIPTION_API_KEY` | Habilitación de módulos y proveedor de voz. |
| Calendar/Zoom | `GOOGLE_CAL_BASE_URL`, `GOOGLE_OAUTH_BASE_URL`, `ZOOM_BASE_URL`, `ZOOM_OAUTH_BASE_URL` | Endpoints base; OAuth client/refresh tokens se guardan por organización. |
| Correo de auth | `AUTH_SMTP_HOST`, `AUTH_SMTP_PORT`, `AUTH_SMTP_USER`, `AUTH_SMTP_PASSWORD`, `AUTH_SMTP_FROM` | SMTP opcional para verificación de Better Auth. IMAP/SMTP de la bandeja se configura por cuenta desde UI y se persiste cifrado. |
| MCP | `MCP_AUTH_BASE_URL`, `MCP_RESOURCE_URL`, `MCP_OAUTH_ISSUER`, `MCP_ALLOWED_CLIENT_IDS`, `MCP_ALLOWED_REDIRECT_URIS`, `MCP_DCR_ENABLED`, `MCP_DCR_ALLOWED_HOSTS`, `MCP_WRITE_ENABLED`, `MCP_DELETE_ENABLED`, `MCP_SEND_ENABLED`, `MCP_ADMIN_ENABLED`, `MCP_AUDIT_RETENTION_DAYS`, `MCP_MAINTENANCE_ENABLED` | Publicación OAuth/DCR, clientes permitidos, capacidades de escritura y retención/mantenimiento. |
| Otros | `PRODUCT_IMAGE_MAX_BYTES_MB`, `PRODUCT_IMAGE_MAX_PER_PRODUCT`, `INTEL`, `WA_MOCK_ENABLED`, `NEXT_PUBLIC_APP_VERSION`, `NEXT_PUBLIC_BUILD_COMMIT`, `SOURCE_COMMIT`, `GIT_SHA` | Límites, pruebas, módulos y procedencia de build. |

Las credenciales de Meta/Zernio, Google, Zoom, Mercado Libre, email e inteligencia suelen guardarse por organización en tablas cifradas, no como variables globales. `.env.example` es una guía; Compose solo pasa a `app` las claves escritas explícitamente en su `environment:`. Una variable definida en el archivo local pero omitida en esa allowlist no llega al contenedor.

## Diagrama de arquitectura real

```mermaid
flowchart LR
  subgraph Client[Cliente]
    Browser[Browser / React]
    Widget[Widget webchat embebido]
    ExternalMcp[Cliente MCP]
    ProviderWebhooks[Proveedores externos]
  end

  subgraph Edge[Entrada / modos de publicación]
    Caddy[Caddy HTTPS<br/>solo Docker Compose]
    Managed[Proxy del hosting<br/>modo Node administrado]
  end

  subgraph App[Monolito Next.js 15 + Node 22]
    Pages[App Router<br/>Server/Client Components]
    Api[Route Handlers REST<br/>Zod + auth/permissions]
    Events[SSE /api/events<br/>bus en memoria por proceso]
    Mcp[MCP Streamable HTTP<br/>OAuth Bearer stateless]
    Workers[Workers in-process<br/>pollers + tareas]
    Domain[Servicios por dominio<br/>CRM, inbox, comercial, finanzas]
    Ai[Pipeline de agente<br/>Copiloto / Laboratorio]
    Media[Filesystem MEDIA_DIR]
  end

  subgraph Data[Persistencia del despliegue]
    Pg[(PostgreSQL<br/>Drizzle ORM + migraciones)]
    Volume[(Volumen persistente<br/>media)]
  end

  subgraph Providers[Servicios externos opcionales/configurables]
    Meta[Meta Graph / WhatsApp]
    Waha[WAHA autohospedado]
    Zernio[Zernio multicanal]
    Google[Google Calendar / Business / GA4 / Ads]
    Email[SMTP / IMAP]
    Ml[Mercado Libre]
    Zoom[Zoom]
    Llm[LLM OpenAI-compatible<br/>ejemplo: Groq]
    Intel[YouTube / SerpApi / Apify / DENUE / Trends]
    CustomerHooks[Webhooks de negocio]
  end

  Browser -->|HTTPS| Caddy
  Browser -->|HTTPS| Managed
  Widget -->|HTTPS, publicKey| Managed
  Widget -->|HTTPS, publicKey| Caddy
  Caddy --> Pages
  Caddy --> Api
  Managed --> Pages
  Managed --> Api
  Pages --> Api
  Pages <-->|EventSource| Events
  ExternalMcp -->|OAuth + JSON-RPC POST| Mcp
  ProviderWebhooks -->|HTTP callbacks| Api
  Api --> Domain
  Api --> Mcp
  Domain --> Pg
  Workers --> Pg
  Workers --> Domain
  Ai --> Pg
  Ai --> Llm
  Domain --> Meta
  Domain --> Waha
  Domain --> Zernio
  Domain --> Google
  Domain --> Email
  Domain --> Ml
  Domain --> Zoom
  Domain --> Intel
  Domain --> CustomerHooks
  Api --> Media
  Media --> Volume

  subgraph Pipeline[Entrega Docker]
    GitHub[GitHub Actions<br/>CI + build Docker]
    Hub[Docker Hub<br/>ghostbreakfast69/lumark-crm]
    GitHub -->|push tags SHA/latest/fecha| Hub
    Hub -.->|pull / actualizar Compose<br/>paso separado| Caddy
  end
```

El diagrama expresa los modos/plumbing presentes en el repo. No indica que todos los proveedores estén conectados, que la cola local se comparta entre réplicas, ni que el push de imagen ejecute el despliegue final.

## Fuentes principales revisadas

`package.json`, `.env.example`, `.env.production.example` (solo plantillas), `AGENTS.md`, `CLAUDE.md`, `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.github/workflows/{ci,docker}.yml`, `src/lib/{env,api,auth,db,ai}.ts`, `src/instrumentation.ts`, `src/server/`, `src/app/api/`, `drizzle/meta/_journal.json` y documentos previos de `docs/` contrastados contra el código.
