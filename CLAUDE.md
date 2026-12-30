# Zorro Tech — Guía para Claude

> Las reglas oficiales para cualquier agente (propiedad de módulos, ramas, migraciones, prohibiciones)
> están en [AGENTS.md](AGENTS.md). Léelo primero: si algo de aquí lo contradice, vale aquel.

Zorro Tech es un CRM de WhatsApp open source (MIT), self-hosted, con agente de IA y
Laboratorio de auto-evaluación. Una instancia = un negocio. Este archivo guía a
Claude Code (u otro asistente) para operar y **modificar** este repositorio —
el caso típico: una agencia adaptando Zorro Tech para un cliente.

## Stack

**Next.js 15 (App Router) + React 19** en monolito · TypeScript estricto
(`strict` + `noUncheckedIndexedAccess`) · Tailwind CSS (sistema de diseño de la
marca Zorro Tech: tokens en `src/app/globals.css`, tema claro/oscuro, acento
white-label por defecto `#65a30d`, fuentes Geist + Instrument Serif + Geist Mono
self-hosted vía `next/font`; el logo vive en `src/lib/brand.ts` y se dibuja con
`src/components/brand-mark.tsx`) ·
**PostgreSQL + Drizzle ORM** (migraciones versionadas en
`drizzle/`, aplicadas al ARRANCAR el contenedor) · **Better Auth** + plugin
organization · **Zod** en todo input externo · nanoid con prefijos (`ct_`,
`cv_`, `msg_`…) · pnpm · Vitest (unit) + guiones E2E en `tests/e2e/`
conducidos con Playwright · Docker multi-stage (standalone, healthcheck
`/api/health`) · deploy en Coolify (Ruta A) o docker compose + Caddy (Ruta B).

Tiempo real por **SSE** (`/api/events`): heartbeat `: ping` ~25s, headers
anti-buffering, catch-up por refetch con `since=`. Sin WebSockets, sin colas
externas: el trabajo en segundo plano (agente, Laboratorio) es in-process.

## Mapa del código (fronteras de modificación)

| Quieres cambiar… | Toca… |
|---|---|
| Cualquier función con IA | Empieza por [docs/ia-y-sistema.md](docs/ia-y-sistema.md): qué ve y hace cada IA, reglas del negocio y diseño del asistente completo |
| El cerebro/proveedor LLM | `src/lib/ai/` (adaptador OpenRouter-compatible, `chatJson<T>`) · IA de respaldo: `src/server/ai/backup.ts` |
| Cualquier llamada a un servicio externo | `src/server/providers/fetch.ts` (única puerta) · registro en `src/lib/providers/catalog.ts` · panel `src/server/providers/monitor.ts` · guía: [docs/integraciones.md](docs/integraciones.md) |
| El comportamiento/prompt del agente | `src/server/ai/prompts.ts` |
| Qué puede hacer la IA de Inicio, sus niveles y el permiso antes de actuar | `src/lib/assistant/capabilities.ts` (catálogo y topes) · `src/server/assistant/` (`execute.ts` es la única puerta) — detrás de `asistente` en `FUNCIONES_NUEVAS` · spec: [030](specs/030-asistente/spec.md) |
| El Copiloto (IA de consulta, solo lectura) y las órdenes de Inicio | `src/server/inicio/commands.ts` · `src/lib/copilot-config.ts` · `src/server/copilot-context.ts` · guía: [docs/copiloto-agente.md](docs/copiloto-agente.md) |
| Lo que la IA manda y pregunta de una propiedad | `src/server/ai/product-card.ts` (ficha) · `src/lib/property-profiling.ts` (preguntas y claves) |
| Las acciones que puede tomar el agente | `src/server/ai/actions.ts` + ejecución en `src/server/ai/pipeline.ts` |
| Las personas o el juez del Laboratorio | `src/server/lab/personas.ts` · `src/server/lab/judge.ts` |
| El canal WhatsApp (Graph API) | `src/lib/meta/` (cliente único) + `src/server/whatsapp/` |
| Los canales opcionales (Instagram, Messenger; ADR-001) | `src/lib/channels.ts` (catálogo) · `src/server/channels/` (capacidades y bandera `CHANNELS`) · `src/server/instagram/` · `src/server/messenger/` · `src/server/zernio/` (transporte y firma de la API unificada, compartido) |
| Campos/tablas | `src/lib/db/schema.ts` → `pnpm db:generate` → migración nueva en `drizzle/` |
| La ingesta/envío de mensajes | `src/server/inbox/` (ingest idempotente, send con guard de sandbox, ventana 24h) |
| Cómo se identifica a un contacto | `src/server/inbox/identity.ts` (teléfono normalizado o `bsuid:<id>`) |
| Conectar TU propio bot en vez del agente | `src/app/api/bot/*` + `src/server/bot/auth.ts` (X-API-Key) |
| La agenda (horarios, huecos, citas) | `src/server/agenda/` — detrás de la bandera `AGENDA` (`flag.ts`) |
| Cómo se entrega la reunión (Zoom, Meet…) | `src/server/agenda/connectors/` + catálogo en `src/lib/agenda-connectors.ts` · guía: [docs/agenda-conectores.md](docs/agenda-conectores.md) |
| La atribución de anuncios y el reporte a Meta | `src/server/attribution/` — detrás de la bandera `ATRIBUCION` (`flag.ts`) + `src/lib/meta/capi.ts` · guía: [docs/atribucion-capi.md](docs/atribucion-capi.md) |
| La trazabilidad de campaña a venta, cobro y proyecto, y la calidad de los datos | `src/lib/attribution.ts` (reglas) · `src/lib/trace-report.ts` (cuentas) · `src/server/traceability/` · `src/server/leads/sale.ts` · `src/components/trace/` · guía: [docs/trazabilidad.md](docs/trazabilidad.md) |
| Las cifras inmobiliarias (precio por m², lista contra cierre, metas) | `src/lib/real-estate.ts` (cuentas) · `src/server/real-estate.ts` · guía: [docs/inmobiliario.md](docs/inmobiliario.md) |
| Los formularios de campañas de Meta y su avance de regreso | `src/server/meta-leads/` + `src/lib/meta-form-lead.ts` · guía: [docs/formularios-meta.md](docs/formularios-meta.md) |
| El reparto de prospectos, el perfil del asesor y las preguntas de la página pública | `src/lib/lead-distribution.ts` (reglas y puntos) · `src/lib/lead-questions.ts` (preguntas y claves de la ficha) · `src/server/distribution/` · `src/server/advisor-portal/profile.ts` · guía: [docs/reparto-prospectos.md](docs/reparto-prospectos.md) |
| Los formularios de Google Ads | `src/lib/google-form-lead.ts` · `src/server/google-leads/` · alta compartida con Meta en `src/server/leads/form-lead.ts` · guía: [docs/formularios-google.md](docs/formularios-google.md) |
| Los públicos de Meta y el permiso para anuncios | `src/server/meta-audiences/` + `src/lib/meta-audience.ts` · `src/server/consents/ads.ts` · guía: [docs/publicos-meta.md](docs/publicos-meta.md) |
| Las publicaciones en Facebook e Instagram (módulo ADS) | `src/lib/social-posts.ts` (reglas y texto propuesto) · `src/server/social/` — detrás de `ads` en `FUNCIONES_NUEVAS` · guía: [docs/publicaciones.md](docs/publicaciones.md) |
| Los respaldos en Google Drive | `src/server/backups/` · ejecutor externo: `scripts/backup-runner.ts` + `.github/workflows/backup.yml` · guía: [docs/respaldos.md](docs/respaldos.md) |
| El canal web de todas las instancias (ADR-003) | `src/server/global-channel/` + `src/lib/global-channel/` — detrás de la bandera `GLOBAL_CHANNEL` (`flag.ts`) · guía: [docs/adr-003-canal-web-multi-instancia.md](docs/adr-003-canal-web-multi-instancia.md) |
| El centro de notificaciones | `src/lib/notifications/` (catálogo de eventos, reglas) · `src/server/notifications/` (registro, motor, entrega) — detrás de la bandera `NOTIFICATIONS` (`flag.ts`) · guía: [specs/025-centro-notificaciones/spec.md](specs/025-centro-notificaciones/spec.md) |
| Los recordatorios | `src/lib/reminders.ts` (cuándo toca) · `src/server/reminders/` (servicio y disparo) · guía: [docs/notificaciones.md](docs/notificaciones.md#recordatorios) |
| En qué terminaron las citas y tareas vencidas | `src/lib/outcomes.ts` (contrato) · `src/server/outcomes/` (qué espera resultado, métricas) · `src/components/outcome-window.tsx` · guía: [docs/notificaciones.md](docs/notificaciones.md#citas-y-tareas-vencidas) |
| Las notas de voz (transcripción) | `src/server/voice/` (cola, descarga, marcas de texto) + `src/server/ai/transcribe.ts` — detrás de la bandera `TRANSCRIPTION` · guía: [docs/notas-de-voz.md](docs/notas-de-voz.md) |
| El servidor MCP (cualquier asistente de IA) | `src/server/mcp/crm-tools.ts` (herramientas `crm_*`) · `src/server/mcp/crm-send.ts` (un envío por clave) · `src/server/mcp/oauth.ts` (accesos) · `src/app/mcp/route.ts` · guía: [README-MCP.md](README-MCP.md) |
| La landing pública del inventario | `src/lib/inventory-landing.ts` (qué se publica) · `src/server/catalog/inventory-landing.ts` · `src/app/inventario/` |
| Agregar una propiedad desde un link | `src/lib/catalog/link-import.ts` (qué se lee de la página; sin adivinar) · `src/server/catalog/link-import.ts` (descarga con límites; no salta bloqueos ni sesiones) |
| Las hojas de cálculo | `src/lib/spreadsheet/` (cálculo propio, plantillas, Excel) · `src/components/spreadsheets/workbook.ts` (une jspreadsheet CE con el modelo). El evaluador de jspreadsheet ejecuta el texto de las celdas como código: sigue anulado en `next.config.ts` |
| Lo que se ve y se guarda durante una caída | `public/sw.js` (reglas) · `src/components/device-cache.tsx` (avisos) — bandera `DEVICE_CACHE` · guía: [docs/copia-en-el-dispositivo.md](docs/copia-en-el-dispositivo.md) |
| UI | `src/components/` + `src/app/(app)/` |

Los mocks del entorno de pruebas viven en `src/app/api/dev/` (wa-mock +
ai-mock) tras un gate único (`src/lib/dev-guard.ts`): 404 incondicional en
producción.

**Identidad de contacto**: Meta está migrando de teléfono a Business-Scoped
User IDs, así que `from` puede no venir. La llave estable es
`contact.wa_identity` (teléfono normalizado 521→52, o `bsuid:<id>`); `phone` es
un atributo OPCIONAL. Nunca asumas que un contacto tiene teléfono.

**Cerebro externo**: `/api/bot/*` (autenticada por `BOT_API_KEY`) deja que un
microservicio propio conduzca la conversación sin que el token de WhatsApp
salga del CRM: marcar leído + "escribiendo…", descargar adjuntos y reiniciar la
conversación de pruebas. Respeta `conversation.ai_enabled`/`handoff_at` igual
que el agente in-process. Sin la key, esa superficie responde 401 y el CRM
funciona igual.

## Reglas de la constitución (no negociables)

Ver [.specify/memory/constitution.md](.specify/memory/constitution.md).

- **Soberanía (II, endurecida — 1.4.0)**: el NÚCLEO depende solo de WhatsApp
  Cloud API + proveedor LLM OpenRouter-compatible opcional; prohibido meterle
  S3/R2, email, billing u otros terceros. Un servicio de terceros solo entra
  como **conector opcional**: apagado por defecto tras bandera (patrón
  ADR-001), aislado tras adaptador con contrato público, con camino sin
  dependencia externa y degradación definida (su fallo jamás bloquea la
  operación core), credenciales del negocio cifradas, y CI que lo prueba
  apagado y encendido. Auth y BD self-hosted.
- **Seguridad (I)**: secretos cifrados en reposo (AES-256-GCM, `lib/crypto`);
  jamás al cliente ni a logs. El token de WhatsApp solo muestra sus últimos 4.
- **Multi-tenancy (III)**: `organization_id` NOT NULL en toda tabla de dominio;
  toda query pasa por `scoped()` de `src/lib/db/tenant.ts`.
- **Idempotencia (IV)**: webhooks dedup por `wa_message_id` UNIQUE; estados
  monotónicos; seeds y migraciones re-ejecutables.
- **Sandbox del Laboratorio**: las conversaciones `is_test` JAMÁS tocan la API
  real — el sender lanza excepción (no lo "arregles": es un guardrail). Lo
  mismo vale para la agenda: una cita de prueba nunca llega a un conector.
- **Módulos opcionales (015, 016)**: lo que no usa toda instancia va detrás de una
  bandera de despliegue, apagado por defecto, con su superficie en 404 y la
  migración aplicada igual. Nunca en una rama aparte
  ([ADR-001](docs/adr-001-canales-opcionales.md),
  [ADR-002](docs/adr-002-conectores-de-agenda.md)).

## Variables de entorno

Ver `.env.example` (cada una con guía inline). Las claves: `APP_BASE_URL`,
`DATABASE_URL`, `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY` (32 bytes base64),
`META_WEBHOOK_VERIFY_TOKEN` (segmento secreto del webhook), `META_APP_SECRET`
(opcional, firma), y para IA:

```bash
OPENROUTER_API_TOKEN=gsk_...  # clave gratis de https://console.groq.com/keys
OPENROUTER_BASE_URL=https://api.groq.com/openai
OPENROUTER_MODEL=openai/gpt-oss-120b
OPENROUTER_JUDGE_MODEL=openai/gpt-oss-20b
```

Los nombres `OPENROUTER_*` se conservan por compatibilidad; el endpoint
predeterminado del proyecto es Groq.

Para el self-test local existe además el modo de pruebas interno (mocks) —
ver `specs/001-zorro-tech-core/quickstart.md`. Nunca actives mocks en producción.

## Manejo de credenciales (obligatorio)

Cuando una feature necesite una variable/credencial nueva: (1) agrégala a
`.env` como placeholder `REEMPLAZA_...` (append), (2) deja guía inline `#` de
cómo obtenerla, (3) resume en el chat y sigue. `.env` está gitignored; para
deploy, las vars van también en la plataforma de hosting (runtime, no build).

## Definición de Hecho REFORZADA (obligatoria)

"Typecheck + lint + build (+ tests)" es el piso, NO el techo. Una feature no
está "Hecha" hasta correr el **self-test de COMPORTAMIENTO de punta a punta**
(Playwright + mocks: `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock,
`OPENROUTER_BASE_URL` → ai-mock) y dejarlo verde: flujo real como usuario,
resultado observable, y el camino infeliz degradando sin colgarse. Prohibido
delegar la prueba al usuario. Si algo depende de un LLM/proveedor externo,
todo turno tolera formato inesperado con extracción robusta + reintentos — un
hipo del proveedor nunca tumba el turno. Al detectar un fallo: diagnostica,
corrige y re-verifica tú mismo hasta verde (loop de auto-corrección).

Gate técnico:

```bash
pnpm db:guard && pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

Guiones E2E por historia en `tests/e2e/*.md`. Parte de ellos ya están
automatizados: con la app viva y los mocks encendidos, `pnpm test:e2e`
(`scripts/e2e-selftest.mjs`) los conduce contra la app real y sale distinto de
cero si algo falla. Al agregar una historia, extiende el arnés en vez de dejar
solo el `.md`.

## Modo Objetivo — Loop SDD

Cuando el dueño da una META (no prompts paso a paso): Discover → Plan →
Execute → Verify → Iterate, de forma autónoma, volviendo solo con el objetivo
verificado en vivo o con un bloqueo real (decisión de producto, credenciales,
acción irreversible/costosa). Agrupa TODAS las preguntas bloqueantes al inicio.
El estado durable son los artefactos SDD en `specs/` (spec/plan/tasks) —
manténlos al día. Invocable como `/loop-sdd <objetivo>`.

## Memoria persistente

Memoria de archivos en `memory/` (índice `memory/MEMORY.md`, cargado por
sesión). Persiste decisiones, gotchas y correcciones; no dupliques lo que el
repo ya registra. Los subagentes con `memory: project` usan
`.claude/agent-memory/`.

## Arquitectura de agentes

1. **Orquestador** = la sesión principal de Claude Code (este CLAUDE.md + skill
   `loop-sdd`).
2. **Subagentes** (`.claude/agents/`): `deploy-ops` (deploy/logs/healthchecks,
   no escribe código de app) · `public-site-builder` (páginas públicas/legales
   y config de paneles externos).
