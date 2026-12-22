# COORDINACION

Rama de estructura: `feat/estructura` (IA 1). Rama de diseño: `feat/diseno` (IA 2). Nunca editar `feat/diseno` desde esta rama.

Reglas vigentes:

- Antes de cada tarea, leer este archivo.
- Al terminar cada tarea, registrar aquí qué cambió, qué archivos se tocaron y qué componentes nuevos debe estilizar IA 2.
- Si IA 2 debe hacer algo, escribirlo en "Pendientes para IA 2".
- Si hay conflicto en un archivo, anotarlo en "Conflictos" y esperar.
- Antes de borrar un módulo, auditar archivos, rutas y referencias; no dejar imports muertos ni rutas huérfanas.
- Al final de cada tarea, ejecutar build y verificar que no haya errores.
- IA 1 no toca estilos, colores ni layout visual. Las secciones/pestañas nuevas se entregan como contenedores estructurales listos para IA 2.

## Estado inicial

- Repositorio: `crm-lumarketing`.
- Base: rama `main` limpia.
- Rama de trabajo creada: `feat/estructura`.

## Registro de tareas

### Tarea 1 — PROSPECTOS → CLIENTES (completada)

- Eliminada la entrada "Prospectos" de `src/config/nav.ts`, la página `src/app/(app)/prospects/page.tsx` y el componente `src/components/prospects/prospects-client.tsx`. No quedan links entrantes a `/prospects`.
- Clientes pasa a ser la única vista comercial de personas: `ContactDto` incorpora `estado` derivado de `customerSince` (`prospecto` | `cliente`), la API `/api/contacts` acepta `?estado=` y la pantalla ofrece filtro y etiqueta de estado.
- La lógica de descarte sigue disponible como API interna (`/api/prospects`, `/api/prospects/dismiss`) para no perder historial; no tiene módulo visible.
- Archivos tocados: `src/config/nav.ts`, `src/lib/types.ts`, `src/server/contacts.ts`, `src/app/api/contacts/route.ts`, `src/components/contacts/contacts-client.tsx`, `tests/unit/prospects-dismiss-ui.test.ts`, `tests/unit/page-header-adoption.test.ts`, `tests/unit/intel-keyword-anchor.test.ts` (fechas relativas; fallaba por tiempo, no por este cambio), archivos eliminados de Prospectos.
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm test` y `pnpm build` OK.

### Tarea 2 — REPORTES → DASHBOARD (completada)

- No existía un módulo "Reportes" en el menú: la única superficie era `/analytics`, un redirect muerto a `/dashboard`, y `AnalyticsClient` estaba huérfano. Se eliminó la ruta `/analytics` y su contenido se movió al Dashboard como pestaña "Reportes".
- `DashboardHome` organiza el Dashboard en pestañas estructurales "Resumen" y "Reportes", con `data-dashboard-tabs` / `data-dashboard-panel` para que IA 2 las estilice. Resumen conserva `DashboardClient`; Reportes monta `AnalyticsClient` con sus métricas, gráficas, filtros y exportaciones.
- Archivos tocados: `src/components/dashboard/dashboard-home.tsx` (nuevo), `src/app/(app)/dashboard/page.tsx`, `tests/unit/dashboard-tabs.test.ts` (nuevo); ruta `src/app/(app)/analytics/page.tsx` eliminada.
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm test` (2032), `pnpm build` OK.

### Tarea 3 — PROPIEDADES → INVENTARIO (completada)

- No existía un módulo "Propiedades": el inventario (`/catalog`) era el único lugar de fichas. Se unificó con campo `tipo` (`producto` | `inmueble`) y `estado` comercial (`disponible`, `reservado`, `vendido`, `rentado`, `retirado`), más `descripción` y `caracteristicas` (jsonb). La bandera heredada `available` sigue significando solo «cotizable».
- La ficha expone nombre, tipo, precio, estado, descripción, características y galería múltiple existente (`ProductImages` ya permite cargar varias imágenes y reordenarlas).
- Archivos tocados: `src/lib/db/schema.ts`, `src/lib/catalog-schema.ts`, `src/server/catalog/service.ts`, `src/app/api/catalog/route.ts`, `src/app/api/catalog/[id]/route.ts`, `src/components/catalog/catalog-client.tsx`; migración nueva `drizzle/0093_inventario_ficha.sql` + journal.
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm db:guard`, `pnpm test` (2032), `pnpm build` OK. La migración no se aplicó localmente porque la `DATABASE_URL` de `.env.local` tiene credenciales desactualizadas contra el contenedor; queda lista para aplicar con la URL correcta.

### Tarea 4 — RENTA + BALANCE → MÓDULO ÚNICO (completada)

- No existía un módulo de Rentas. Se creó un contrato de renta mínimo y funcional: tabla `rental_contract`, alta/listado por API y generación automática de cargos mensuales en `charge` (con `rental_contract_id`). Al pagar esos cargos con el flujo existente se crea un `payment`, que ya entra en el balance. No se duplicó la lógica financiera.
- `/balance` pasa a ser el módulo "Rentas y Balance", con pestañas estructurales Rentas / Balance / Resumen. `BalanceClient` se conserva íntegro dentro de la pestaña Balance; Resumen muestra rentas cobradas/por cobrar junto a ingresos, egresos y balance.
- Archivos tocados: `src/lib/db/schema.ts`, `src/lib/db/ids.ts`, `src/server/rentas/service.ts` (nuevo), `src/app/api/rentas/contratos/route.ts` (nuevo), `src/components/finance/rentas-client.tsx` (nuevo), `src/components/finance/rentas-y-balance-client.tsx` (nuevo), `src/app/(app)/balance/page.tsx`, `src/config/nav.ts`, `drizzle/0094_rentas_balance.sql` + journal, `tests/unit/rentas-balance-tabs.test.ts` (nuevo).
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm db:guard`, `pnpm test` (2035), `pnpm build` OK. La migración 0094 queda pendiente de aplicar con una `DATABASE_URL` válida, igual que la 0093.

### Tarea 5 — COPILOTO (completada)

- Retirada la entrada "Copiloto" del menú y el botón de acceso de la cabecera. Eliminadas la página `/copiloto`, el componente de chat, las rutas `/api/copilot/chat` y `/api/copilot/conversations/*`, el contexto de servidor del chat y su prueba de propiedad.
- Se conservan `/api/copilot/settings`, `components/settings/copilot-client.tsx` y `lib/copilot-config.ts` porque son configuración usada por Ajustes y por la clave LLM compartida con el Agente; no son el módulo de chat.
- Archivos tocados: `src/config/nav.ts`, `src/components/app-header.tsx`, `tests/unit/copilot-removal.test.ts` (nuevo); archivos eliminados de la pantalla y las rutas de chat.
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm test` (2037), `pnpm build` OK.

### Tarea 6 — ROLES + RBAC + AJUSTES (completada)

- El módulo Ajustes queda organizado en grupos/pestañas internas: General, Roles y Permisos, Conexiones y Operación (`data-settings-group` / `data-settings-tab`). No se eliminó ninguna pantalla de ajustes existente.
- Nueva pestaña "Roles y Permisos" con matriz owner/miembro y gestión de equipo reutilizando `TeamClient`. Toda la lógica RBAC existente (sesión, `withAuth`, `withOwner`, gates por rol) queda intacta; solo cambió la organización de la navegación.
- Archivos tocados: `src/components/settings/settings-nav.tsx`, `src/components/settings/roles-permissions-client.tsx` (nuevo), `src/app/(app)/settings/roles/page.tsx` (nuevo), `tests/unit/settings-roles-tabs.test.ts` (nuevo).
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm test` (2039), `pnpm build` OK.

### Tarea 7 — PIPELINE PERSONALIZABLE (completada)

- Las etapas siguen guardadas en `pipeline_stage` (BD) y se siembran solo para organizaciones nuevas. Etapas por defecto: Nuevo contacto, Calificado, Visita agendada, Negociación, Cierre ganado, Cierre perdido.
- `StageManager` permite renombrar, agregar, eliminar (con confirmación y `moveTo` para reasignar tarjetas) y reordenar con drag & drop. Nuevo endpoint `POST /api/pipeline/stages/reorder` persiste el orden completo en la BD.
- Se retiró la restricción que impedía borrar etapas `won`/`lost`; ahora cualquier etapa puede eliminarse y sus tarjetas se reubican con evento de historial.
- Archivos tocados: `src/server/auth/on-signup.ts`, `src/app/api/pipeline/stages/route.ts`, `src/app/api/pipeline/stages/[id]/route.ts`, `src/app/api/pipeline/stages/reorder/route.ts` (nuevo), `src/components/pipeline/stage-manager.tsx`, `tests/unit/pipeline-custom-stages.test.ts` (nuevo).
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm test` (2042), `pnpm build` OK.

### Tarea 8 — CALENDARIO ÚNICO (completada)

- Se conserva "Citas" (`/bookings`) como único calendario operativo: es el que usa el conector de Google Calendar y el flujo de citas con sincronización creada/editada/borrada (`bookings-sync.ts`).
- Se eliminó el segundo calendario "Pendientes"/CalTodo: ruta `/todo`, menú, componentes, API `/api/caltodo/*` y servidor `server/caltodo/*`. Se conservaron los helpers de zona horaria de `lib/caltodo.ts` porque los formularios de Citas los usan, y la sincronización de tareas de proyecto con Google sigue intacta.
- Verificación específica: `agenda-bookings-sync.test.ts` (20 pruebas, creación/edición/borrado), `agenda-poller.test.ts` y `google-personal-routes.test.ts` en verde.
- Archivos tocados: `src/config/nav.ts`, `src/app/api/prospects/dismiss/route.ts` (comentario), `tests/unit/page-header-adoption.test.ts`, `tests/unit/calendario-unico.test.ts` (nuevo); eliminados los módulos CalTodo.
- Verificación general: `pnpm typecheck`, `pnpm lint`, `pnpm test` (2031), `pnpm build` OK.

## Pendientes para IA 2

- No hay componentes nuevos de IA 2 en la tarea 5; solo se retiraron enlaces y superficies.
- Estilizar los items arrastrables `data-pipeline-stages-list` en `src/components/pipeline/stage-manager.tsx`. Se conservaron los botones Subir/Bajar como alternativa accesible.
- Estilizar `data-settings-group` y `data-settings-tab` en `src/components/settings/settings-nav.tsx`, y la matriz `data-roles-matrix` / `data-roles-miembros` en `roles-permissions-client.tsx`.
- Estilizar las pestañas `data-rentas-tabs` y el panel `data-rentas-panel` de `src/components/finance/rentas-y-balance-client.tsx`, y el formulario/historial `data-rentas-form` / `data-rentas-historial` de `rentas-client.tsx`.
- Estilizar las pestañas `data-dashboard-tabs` y el panel `data-dashboard-panel` de `src/components/dashboard/dashboard-home.tsx`. No se aplicaron clases visuales nuevas.
- Estilizar los selectores `aria-label="Tipo de ficha"` / `"Estado de la ficha"`, los campos de descripción/características y las insignias `data-inventario-tipo` / `data-inventario-estado` / `data-inventario-caracteristicas` en `src/components/catalog/catalog-client.tsx`.

### Tarea 9 — CANALES DE COMUNICACIÓN (completada)

- Auditoría: implementados WhatsApp (Graph/WAHA/Zernio), Instagram, Messenger, TikTok, Google Business, comentarios públicos, Mercado Libre, Webchat y correo (IMAP/SMTP). Correo ya convive con la Bandeja mediante `?channel=email`; se reforzó con `data-channel` en los controles de canal.
- Activadas todas las superficies implementadas con `CHANNELS=whatsapp,instagram,messenger,tiktok,comments,mercado_libre,webchat` y `GOOGLE_BUSINESS=on` en `.env`. Las credenciales NO se inventaron: se documentaron nombres y guía en `.env.example`.
- Corregidos los guards de los webhooks de Instagram y Messenger: antes se abrían si solo TikTok estaba encendido; ahora exigen su propio canal.
- No existen SMS ni llamadas telefónicas en el código: requieren elegir proveedor (por ejemplo, un gateway SMS y un proveedor de voz) antes de poder implementarlas. Quedan listadas como pendientes de decisión, no como canales falsos en la Bandeja.
- Archivos tocados: `src/lib/channels.ts` (documentación de activación), `.env`, `.env.example`, `src/app/api/webhooks/ig/[webhookToken]/route.ts`, `src/app/api/webhooks/messenger/[webhookToken]/route.ts`, `src/components/inbox/conversation-list.tsx`, `tests/unit/canales-unificados.test.ts` (nuevo).
- Verificación: `pnpm typecheck`, `pnpm lint`, `pnpm test` (2035), `pnpm build` OK, incluidas las pruebas de webhooks duraderos de IG/Messenger.

## Configuraciones que debe aportar el usuario

- WhatsApp: `META_WEBHOOK_VERIFY_TOKEN`, `META_APP_SECRET` y/o cuenta Zernio (`accountId`, API key, signing secret en Ajustes) o WAHA (`WAHA_BASE_URL`, `WAHA_API_KEY`).
- Instagram/Messenger/TikTok/comentarios: credenciales de la cuenta Meta o de Zernio por negocio, más `IG_GRAPH_BASE_URL` / `ZERNIO_BASE_URL` si se usa un proxy.
- Google Business: `GOOGLE_BUSINESS=on` ya está puesto; conectar la cuenta desde Ajustes → Google Business.
- Webchat: orígenes permitidos en `TRUSTED_ORIGINS` y clave pública generada en Ajustes → Chat del sitio.
- Correo: `AUTH_SMTP_HOST`, `AUTH_SMTP_PORT`, `AUTH_SMTP_USER`, `AUTH_SMTP_PASSWORD`, `AUTH_SMTP_FROM` y credenciales IMAP (`AUTH_IMAP_HOST`, `AUTH_IMAP_PORT`, `AUTH_IMAP_USER`, `AUTH_IMAP_PASSWORD`) en la cuenta de Ajustes → Correo.
- SMS y llamadas: decidir proveedor y entregar credenciales; hoy no hay adaptador en el repositorio.

## Auditoría final y corrección de entorno (11-29)

- Los cambios de IA 1 se commitaron en `5dc13da` y se integraron en `main` mediante `e98628a`; el historial completo ya está pusheado a `origin/main`.
- El servidor escuchando en `http://localhost:3000` pertenecía a `/Users/ghostbreakfast/Desktop/SISTEMA LUMARK PROPIEDADES/base`, no a este repo. Por eso la UI visible seguía mostrando los módulos antiguos.
- Se corrigió `.env.local`: `DATABASE_URL` apuntaba a la BD `lumark` compartida con el otro proyecto (esquema incompatible). Ahora apunta a una BD propia `crm_lumarketing` en el mismo PostgreSQL local; se aplicaron todas las migraciones con `pnpm db:migrate` y `pnpm db:guard` quedó en verde.
- Este CRM se sirve en modo producción en `http://localhost:3100` con `next start` (log `/tmp/crm-prod.log`) y `APP_BASE_URL=http://localhost:3100`.
- Verificación en vivo: login `demo@lumark.mx` / `Lumark2026!`; `/api/catalog` devuelve `tipo/estado/caracteristicas`; `/api/rentas/contratos` devuelve contratos y genera 12 cargos mensuales; `/api/pipeline/stages` devuelve "Nuevo contacto"; rutas `/prospects`, `/copiloto`, `/todo`, `/analytics` responden 404; `/catalog`, `/balance`, `/settings/roles` responden 200.
- El push a `origin/main` ya se realizó; `main` está sincronizada en `c47398b`.

## Ajustes visuales/funcionales posteriores (11-29, segunda ronda)

- `Crédito y Balance`: renombrado en el menú y en la cabecera. Se conservó `BalanceClient` completo y sus acciones; las pestañas ahora viven dentro de `PageHeader` con el mismo patrón que Agente, y las vistas Crédito/Resumen usan `Card`/`Badge` en vez de HTML crudo.
- Roles y Permisos: matriz y lista de miembros reescritas con `Card`, `Badge` y `ContactAvatar`; ya no muestran texto pegado ni tabla sin estilo.
- Inventario: la tarjeta ahora muestra galería con miniaturas, tipo, estado, descripción, características y botón de descarga de ficha PDF (`GET /api/catalog/[id]/ficha`). `/api/catalog` devuelve la galería completa.
- Pipeline: las tarjetas muestran teléfono, origen/medio, propiedad de interés (si `ficha` la trae), último contacto, alta, calificación, seguimiento y mensajes sin leer. `/api/pipeline/board` entrega esos datos.
- Citas: verificado el flujo completo desde Playwright; "Nueva cita" abre el formulario y "Crear cita" / "Crear bloqueo" persiste el registro (`bk_0b2tz1eivu4217jtbc5d`). Se renombraron los botones de envío para que la acción sea explícita.
- Canales: `.env.local` tenía `CHANNELS` corto que sobreescribía `.env`; se actualizó con todos los canales y `GOOGLE_BUSINESS=on`. La Bandeja ya no muestra canales apagados.

## Última ronda — PRD, rendimiento y expedientes

- Inventario reorganizado como "Inventario de Propiedades": KPIs (valor portafolio, ticket promedio, prospectos activos, comisiones 5%), buscador, filtros (operación, tipo, ubicación, precio, estatus, asesor), chips rápidos y vistas Tarjetas / Tabla / Resumen. Tarjetas con foto, badges, precio, código, specs, asesor, descarga de ficha PDF y acceso a expediente.
- Pipeline reorganizado como "Pipeline Comercial de Prospectos": vistas Kanban / Lista / Forecast, filtros de asesor/origen/ticket y KPIs (pipeline total, citas, ofertas, comisiones 4%). Tarjetas enriquecidas con teléfono, origen, última actividad, alta, calificación, seguimiento y no leídos.
- Crédito y Balance: pestaña Crédito con KPIs de cartera, facturación, cobranza, mora y vencimientos; tabla operativa con aplicación directa de pago.
- Expedientes restaurado: `/expedientes` en el menú, vista por contratos/clientes y **carpetas de documentos PDF**. Solo se acepta PDF (firma `%PDF-`; se rechazan imágenes con 415). Archivos se guardan en `MEDIA_DIR/expedientes/<id>.pdf` y se descargan por `/api/expedientes/documentos/[id]`.
- Corregido `MEDIA_DIR`: `.env` ahora apunta a `./.dev-media` (antes el código caía en `/data/media`, inexistente, y las fotos fallaban). Subida de foto verificada (201).
- Optimización: `galleryByProducts()` resuelve todas las galerías del catálogo en una sola consulta (antes N+1); `rentalSummary()` reutiliza los cargos ya consultados y usa `paidAmount` (antes consultaba pagos por separado); el listado de expedientes filtra en SQL en vez de en JS.
- Verificación: `tsc`, `eslint`, `vitest` (2040) y `next build` en verde; flujos probados en vivo en `http://localhost:3100`.

## Ronda final — copiloto, créditos, expedientes y usabilidad

- Copiloto restaurado: menú, cabecera, `/copiloto`, componente de chat, rutas `/api/copilot/chat` y `/api/copilot/conversations/*`, contexto de servidor y prueba de propiedad. Se conservó la configuración en Ajustes.
- Créditos: alta existente + borrado con `DELETE /api/rentas/contratos/[id]` (elimina contrato, cargos y pagos asociados) y botón "Eliminar crédito" en la vista.
- Expedientes: creación de expedientes propios (`POST /api/expedientes`), borrado (`DELETE /api/expedientes/[id]`) y documentos PDF por carpeta con `scope=expediente`.
- Dashboard: se corrigió el contenedor (`flex h-full min-h-0 flex-col` + panel `min-h-0 flex-1 overflow-hidden`); verificado scroll real de 820 px visibles sobre 2661 px de contenido.
- Citas: el formulario de alta ahora se muestra arriba del calendario al pulsar "Nueva cita", así que queda visible de inmediato; botón de envío "Crear cita"/"Crear bloqueo".
- Ficha PDF de inventario rediseñada: cabecera corporativa, tablas de datos/características, descripción ajustada, galería con fotos embebidas y pie de página numerado. Generada de 881 KB con la foto del producto.
- `ATRIBUCION=on` añadido al entorno para encender Conversions API (Meta); Mercado Libre y correo siguen "Sin configurar" hasta que se aporten credenciales reales.
- Verificación: `tsc`, `eslint`, `vitest` (2041), `next build` en verde; APIs de crédito y expediente probadas en vivo; PDF descargado correctamente.

## Marca Lumark PropTech Canvas aplicada

- `src/app/globals.css`: se integró el sistema de diseño propuesto (Plus Jakarta Sans, navy `#1e3a8a`, cobalto `#2563eb`, lienzo lavanda, superficies/bordes, estados semánticos, radios, sombras, scrollbars, `.lumark-card`, `.lumark-glass`, badges, botones y `animate-ping-subtle`). Compatible con el tema oscuro existente (`data-theme="dark"` y `.dark`).
- `src/app/layout.tsx`: Geist ya no ocupa `--font-sans`; el sans de Tailwind usa Plus Jakarta Sans. Se conservan Instrument Serif y Geist Mono para acentos editoriales/mono.
- `src/lib/branding.ts`: default de la instancia cambiado a `LUMARK PROPIEDADES` con acento navy; añadido preset "Navy Lumark".
- Pruebas de branding/favicon/layout actualizadas al nuevo default. Verificado en navegador: `font-family` Plus Jakarta Sans, fondo `rgb(250,248,255)` y acento `#1e3a8a`.
- Verificación: `tsc`, `eslint`, `vitest` (2041), `next build` en verde.

## Rediseño visual final — Material PropTech Canvas (segunda entrega)

- `globals.css`: paleta completa Lumark PropTech Canvas para claro y oscuro (`--color-surface*`, `--color-primary*`, `--color-secondary*`, `--color-tertiary*`, `--color-error*`, `--color-on-*`, `--color-outline*`), junto con `--font-display/--font-sans/--font-mono`, scrollbar personalizada, `.custom-scrollbar`, `::selection` y mapeo de los tokens antiguos (`--bg`, `--accent`, `--success`, etc.) a los nuevos para no romper componentes existentes.
- `layout.tsx`: carga de Plus Jakarta Sans, DM Sans y JetBrains Mono con `next/font/google`; `body` usa `bg-surface text-on-surface font-sans antialiased`; se conservó Instrument Serif self-hosted para acentos editoriales.
- `tailwind.config.ts`: nuevas utilidades `bg-surface*`, `text-on-surface`, `bg-primary`, `text-on-primary`, `border-outline-variant`, `font-display`, `font-mono` (JetBrains), además de los colores semánticos; las clases anteriores siguen funcionando porque apuntan a los mismos tokens.
- Verificado en navegador: claro = superficie `#faf8ff`, primary `#00236f`, texto `#131b2e`, cuerpo DM Sans, display Plus Jakarta Sans; oscuro = superficie `#0b1120`, primary `#2563eb`, texto `#f1f5f9`.
- Prueba añadida/actualizada para el mock de `next/font/google` en el test del layout.
- Verificación: `tsc`, `eslint`, `vitest` (2041), `next build` en verde.

## Ajustes finales de UI (Poppins / gris / deudas)

- Tipografía única Poppins en display, cuerpo y cifras (`next/font/google`); se retiraron Plus Jakarta Sans, DM Sans y JetBrains Mono del runtime.
- Paleta virada a blanco y grises: primary `#374151`, superficies `#ffffff`/`#f9fafb`/`#f3f4f6`, texto `#111827`; azules de marca reemplazados por grises. Tema oscuro usa grises slate.
- Bordes más redondeados (controles 16 px, tarjetas 24 px, paneles 32 px) y sombras más profundas para dar sensación de profundidad.
- Pestañas Resumen/Reportes separadas con espacio, borde inferior y estado activo/inactivo.
- "Roles y Permisos" y "Equipo" unificados en un solo espacio de configuración; `/settings/team` redirige a `/settings/roles` y la matriz incluye la gestión de equipo.
- Crédito: nueva alta manual de deudas (`POST /api/rentas/cargos`) con concepto, monto, contrato opcional y fecha de pago; aparece en la tabla de cobranza.
- Verificación ejecutada: `tsc`, `eslint`, `vitest` (2041) y `next build` en verde. En navegador: Poppins activa, fondo blanco, primary gris `#374151`, pestañas separadas, alta manual de deuda probada con `201` y cargo visible en la tabla.

## Ficha PDF — orden y estructura

- Corregido el solape del título con la cabecera: el contenido ahora empieza por debajo de la banda (`y = height - 104`) y la banda incluye kicker "LUMARK PROPIEDADES" y "Ficha de inventario".
- Paleta del PDF alineada con el CRM: cabecera y acentos en gris (`#374151`/`#6b7280`), sin azul.
- Orden: kicker → título → bloque destacado de precio → tabla de datos (tipo, estado, código) → Resumen → Descripción → Características en filas alternas → Galería fotográfica con fotos embebidas → pie con fecha y paginación.
- Verificación: descarga `200`, PDF de 881 KB con foto embebida; `tsc`, `eslint`, `vitest` (2041) y `next build` en verde.

## Auditoría funcional y correcciones finales

- Scrolling: `AppShell` ahora usa `main overflow-y-auto overscroll-contain`; auditado con Playwright en Dashboard, Inventario, Crédito, Pipeline, Expedientes, Citas, Configuración y Bandeja: todos tienen contenedor con scroll real.
- Citas: `findSlot` acepta minutos arbitrarios dentro del horario laboral (antes solo multiples de `slotMinutes`), respetando aviso previo, rango futuro y solapamiento. Horario default ampliado a L-V 08:00-20:00 y aplicado a la instancia. Probada cita a las 08:09 → `201`.
- Desplegables: chevron global con trazo grueso y centrado, versión clara y oscura.
- Login: si hay logo subido, el panel de marca muestra **solo el logo** (sin nombre ni tagline); si no hay logo, conserva el wordmark anterior.
- Expedientes: se eliminaron las carpetas predefinidas; el usuario escribe nombre de carpeta y nombre de archivo y sube un PDF. La API acepta carpetas libres saneadas.
- Inventario: campos explícitos para **Baños** y **Autos** que se guardan en `caracteristicas`; selects con estilo consistente (bordes redondeados, sombra, chevron propio).
- Instancias: apartado "Negocios de la instancia" restaurado dentro de Roles y Permisos, solo para el operador de la instancia. Probado crear negocio (`201`) y borrarlo (`200`).
- PDF: quitados Tipo, Estado y Código; queda kicker, título, precio destacado, descripción, características y galería.
- Auditoría API: todas las rutas principales responden `200`; probados alta/borrado de contacto, producto, miembro de equipo y negocio, además de carga de PDF y pago de deuda. Datos de prueba eliminados.
- Verificación: `tsc`, `eslint`, `vitest` (2041), `next build` en verde.

## Cierre — diferenciación visual y campos finales

- Ficha PDF reordenada: galería primero (hasta 2 columnas para ahorrar espacio), luego precio, resumen, descripción y características. Sin tipos/estado/código.
- Marca: con logo subido, la barra lateral y la pantalla de acceso muestran solo el logo, sin wordmark ni tagline. Sin logo, se conserva el texto anterior.
- Pipeline: cada etapa tiene color propio según su naturaleza (éxito, pérdida, visita, negociación, calificación, abierta) en borde superior, punto y contador; las tarjetas de Forecast heredan el color.
- Inventario: estados con colores semánticos y campos explícitos para Recámaras, Baños, Autos y Superficie (m²), todos persistidos en `caracteristicas`.
- Auditoría visual final verificada en navegador: etapa coloreada, sidebar sin texto con logo, campo Recámaras y chevrons personalizados.
- Verificación: `tsc`, `eslint`, `vitest` (2041), `next build` en verde.

## Ficha properties en JSON

- `GET /api/catalog/[id]/ficha?format=json` devuelve la misma ficha del PDF como JSON: id, nombre, tipo, estado, precio (centavos/moneda/formato), resumen, descripción, características y fotos con URL pública.
- En la tarjeta del inventario se añadió el enlace "JSON" junto al de descarga PDF.
- Verificado en vivo con la propiedad `cat_irafcdqlo5vd5okf8lll`, devolviendo 4 fotos y todos los campos.

## Descarga de ficha

- El botón "JSON" se retiró de las tarjetas del inventario. Cada ficha solo ofrece el icono de descarga, que apunta a `/api/catalog/{id}/ficha` y devuelve `application/pdf` con `Content-Disposition: attachment`.
- El endpoint `?format=json` se conserva solo como API, sin acceso desde la UI.

## Corrección final de descarga PDF

- Se retiró el botón "JSON" de la tarjeta: el icono de descarga apunta únicamente a `/api/catalog/{id}/ficha`, que responde `application/pdf` con `Content-Disposition: attachment`.
- Se corrigió el error `WinAnsi cannot encode` que hacía fallar el PDF cuando la descripción traía emojis; ahora el texto se normaliza antes de dibujarlo (comillas, guiones y caracteres fuera de WinAnsi).
- Verificado en vivo: `200`, `application/pdf`, `attachment; filename="ficha-verona-residencial-entrada-a-santa-fe-tijuana.pdf"`.

## Texto del PDF

- Título del documento cambiado a "Ficha tecnica de propiedad", tamaño 14 en la cabecera.
- El nombre del inmueble ahora se ajusta a varias líneas dentro del ancho de página; ya no se corta al final.
- Se eliminó el texto "Imagen de la ficha" y cualquier pie de foto; la galería muestra solo las imágenes.
- Descarga verificada: `200`, `application/pdf`, `attachment`.

## Filtros rápidos

- Se retiraron los chips "Filtros rápidos" del inventario junto con su estado y lógica. Se conservan los filtros principales y "Restablecer filtros".
- Verificado en HTML del `/catalog`: ya no aparece "Solo Exclusivas" ni "Filtros rápidos".

## Ficha ampliada de propiedades

- El modal de alta/edición de inventario pasa de `max-w-lg` a `max-w-6xl` y se organiza en cuatro pasos: Lo esencial, Detalles, Multimedia y Publicación.
- Se añaden campos para propiedad: código, operación, subtipo, calle, número, colonia, código postal, ciudad, estado, recámaras, baños, autos, superficie, terreno, antigüedad, precio, moneda, comisión, honorarios, agencia/anunciante, asesor, video y URL del sitio. Los campos nuevos se guardan en `caracteristicas` (JSONB) con claves estables; no se creó migración ni se cambió el contrato de la API.
- El panel lateral resume en vivo título, operación, precio, ubicación y características principales.
- La tarjeta y el PDF siguen leyendo los mismos campos por `charValue`, sin consultas adicionales ni dependencias nuevas.
- Archivos tocados: `src/components/catalog/catalog-client.tsx`, `tests/unit/catalog-costs-ui.test.ts` (actualiza el nombre del campo de precio en la aserción de cableado).
- Verificación: `tsc --noEmit`, `eslint .`, `vitest run` (2041/2041) y `next build` OK.

## Ficha de propiedades: campos mínimos

- Se conservan solo los campos que alimentan la tarjeta, los filtros, la ficha PDF y el bot: tipo, subtipo, título, descripción, operación, precio, moneda, ubicación, código, recámaras, baños, autos, superficie, asesor, sitio web, estado, descripción corta, fotos y características adicionales.
- La dirección se unifica en un solo campo «Ubicación»; se retiraron calle, número, código postal, colonia, ciudad y estado por separado. También se retiraron terreno, antigüedad, comisión, honorarios, agencia y URL de video como campos propios: pueden capturarse en «Características adicionales».
- Inventario piezas y costos de producción solo aparecen cuando la ficha es `producto`.
- Los datos antiguos no se pierden: las claves que ya existían en `caracteristicas` siguen siendo leídas por la tarjeta y el PDF; el editor muestra solo los campos vigentes.
- Archivos tocados: `src/components/catalog/catalog-client.tsx`.
- Verificación: `tsc --noEmit`, `eslint`, `vitest run` (2041/2041) y `next build` OK.

## Dos pipelines: prospectos y clientes

- `pipeline_stage` incorpora la columna `pipeline` (`prospectos` por defecto) con índice por organización/pipeline/posición. Migración `0097_pipeline_clientes.sql` + journal; aplicada localmente.
- El pipeline de prospectos conserva sus seis etapas actuales. El pipeline de clientes se siembra perezosamente la primera vez que se abre, con: Nuevo cliente, En seguimiento, Buscando propiedad, Visita agendada, Negociación, Cliente cerrado y Cierre perdido.
- La ruta `/api/pipeline/board?pipeline=...` filtra etapas y tarjetas por pipeline. El tablero trae un selector «Prospectos / Clientes» en la cabecera; el título, el botón de alta, los encabezados y los KPIs cambian según la selección.
- El cajón de la tarjeta incluye «Tipo de oportunidad» con Prospecto/Cliente. Cambiarlo mueve la tarjeta a la primera etapa del otro pipeline por la misma puerta de historial que el arrastre, y deja al usuario en el pipeline destino.
- «Gestionar etapas» y «Nuevo prospecto/Nuevo cliente» trabajan solo sobre el pipeline seleccionado. Las etapas de destino al borrar no pueden cruzar de un pipeline a otro.
- Los caminos automáticos que crean oportunidades (agente, importación, reset del bot, citas) siguen usando el pipeline de prospectos o el pipeline de la tarjeta, nunca el otro por accidente.
- Archivos tocados: `src/lib/pipeline.ts` (nuevo), `src/lib/db/schema.ts`, `src/lib/types.ts`, `src/server/leads/pipeline.ts` (nuevo), `src/app/api/pipeline/board/route.ts`, `src/app/api/pipeline/stages/route.ts`, `src/app/api/pipeline/stages/[id]/route.ts`, `src/app/api/pipeline/leads/[id]/route.ts`, `src/server/ai/pipeline.ts`, `src/server/inbox/lead-activity.ts`, `src/app/api/contacts/import/route.ts`, `src/app/api/bot/reset/route.ts`, `src/server/agenda/service.ts`, `src/components/pipeline/pipeline-client.tsx`, `src/components/pipeline/new-lead-dialog.tsx`, `src/components/pipeline/lead-drawer.tsx`, `src/components/pipeline/stage-manager.tsx`, `tests/unit/pipeline-dual.test.ts` (nuevo), `drizzle/0097_pipeline_clientes.sql`, `drizzle/meta/_journal.json`.
- Verificación: `tsc --noEmit`, `eslint .`, `db:guard`, `vitest run` (2045/2045) y `next build` OK.

## Inventario: tipo de propiedad y financiamiento

- El editor de propiedades ofrece «Tipo de propiedad» con Casa, Departamento, Renta, Bodega, Terreno, Nave industrial, Local comercial, Oficina y Hectáreas, y «Tipo de financiamiento» con Infonavit, Fovissste, Contado y Bancario.
- El inventario incorpora los filtros «Tipo de propiedad» y «Tipo de financiamiento», que combinan con los existentes y se limpian con «Restablecer filtros».
- Ambos datos se guardan en `caracteristicas` con las claves `Subtipo` y `Financiamiento`; la tarjeta, el PDF y el bot siguen leyendo las mismas claves.

## Plantilla de clientes: cliente o prospecto

- Los diálogos «Nuevo cliente» y «Editar cliente» incluyen «Tipo de contacto» con Cliente/Prospecto.
- Al guardar, `estado` actualiza `customer_since` y la oportunidad del contacto se abre o se mueve al pipeline de `clientes` o `prospectos`, en su primera etapa. Si el contacto ya tenía lead en el otro pipeline, se usa la misma puerta de historial que el arrastre.
- Archivos tocados: `src/components/contacts/contacts-client.tsx`, `src/components/contacts/new-contact-dialog.tsx`, `src/app/api/contacts/[id]/route.ts`, `src/server/contacts.ts`, `src/server/leads/contact-pipeline.ts` (nuevo).

## Acceso y navegación

- La pantalla de acceso centra el panel del formulario; el sello con la inicial «L» se sustituye por el logo Lumark Group cuando el negocio lo tiene cargado, y queda centrado sobre el borde superior de la tarjeta.
- Copiloto sale de `NAV_FOOTER` y permanece accesible únicamente como icono en la cabecera; la ruta, el chat y la configuración en Ajustes no cambian.
- Archivos tocados: `src/app/(auth)/layout.tsx`, `src/app/(auth)/zorro-auth.css`, `src/config/nav.ts`, `tests/unit/copilot-removal.test.ts`.

## Colores compartidos y tipos de gráfica

- Se unifica la paleta de seis series en `src/app/globals.css`: azul marino, verde, naranja, lila, teal y morado, con la misma definición en tema claro y oscuro. El verde comparte significado con los estados positivos y el naranja con los de atención.
- `src/lib/chart-colors.ts` expone la paleta y los tonos semánticos de énfasis. Las tarjetas KPI usan ese mismo tono para el badge de tendencia: verde para subida, rojo para bajada, gris para neutro.
- El dashboard incorpora una sección «Tipos de gráfica» con datos reales del período para los seis estilos solicitados: barras, líneas, pastel, columnas, donut y área. Columnas y donut son envoltorios explícitos sobre las gráficas existentes, sin duplicar la lógica.
- Archivos tocados: `src/app/globals.css`, `src/lib/chart-colors.ts` (nuevo), `src/components/dashboard/charts.tsx`, `src/components/dashboard/kpi-card.tsx`, `src/components/dashboard/chart-types-section.tsx` (nuevo), `src/components/dashboard/dashboard-client.tsx`, `tests/unit/dashboard-chart-colors.test.ts` (nuevo).
- Verificación: `tsc --noEmit`, `eslint .`, `vitest run` (2049/2049) y `next build` OK.

## Ajustes posteriores al despliegue local

- El selector de pipelines no se veía porque el servidor de `next start` seguía sirviendo el build anterior en memoria. Se reconstruyó y se reinició el proceso en `localhost:3100`; el chunk servido ya contiene `data-pipeline-selector`.
- La ficha del cliente usa la misma paleta semántica del dashboard: etapa, monto, prioridad, estado, fuente y consentimiento se colorean con verde, naranja, rojo o gris según su significado. El panel de consentimiento cambia de tono cuando hay autorización.
- Archivos tocados: `src/components/contacts/contacts-client.tsx`.
- Verificación: `tsc --noEmit`, `eslint`, `vitest run` (2049/2049), `next build` y `/api/health` 200 tras el reinicio.

## Auditoría final del día

- Verificado en código y en el bundle servido: filtros de inventario, selector de pipelines, desplegable Cliente/Prospecto, login centrado con logo, Copiloto solo en cabecera, seis tipos de gráfica y colores semánticos en la ficha del cliente.
- Base de datos: columna `pipeline` aplicada; 6 etapas de prospectos y 7 de clientes sembradas. Migración `0097` en el journal y guardia OK.
- Servidor `localhost:3100` reiniciado con el build final; `/api/health` responde 200.
- `db:guard`, `tsc --noEmit`, `eslint .`, `vitest run` (2049/2049) y `next build` OK.
- Todo el trabajo del día quedó en `origin/main` en los commits `26c09f8`, `264ea3c` y `ea5a07f`.

## Auditoría de producción y correcciones

- El error del pipeline en producción se debía a que el despliegue servía el frontend nuevo contra una base sin la columna `pipeline_stage.pipeline`. Se añade una puerta idempotente (`pipeline-schema.ts`) que crea la columna y el índice antes de consultarlos; se usa en tablero, etapas, leads, historial, agente, laboratorio, importación y agenda.
- El error `column "tipo" does not exist` del Laboratorio tenía la misma causa con `catalog_product.tipo/estado/caracteristicas`. Se añade `ficha-schema.ts` y se invoca desde la IA, el catálogo y la ficha PDF para autorreparar la ficha unificada.
- Módulo **Tareas**: ya existía y ahora está en la navegación bajo Trabajo, con enlace al Dashboard desde ambas pantallas. Se quitó el encabezado «Detalle por área» del Dashboard.
- Login: queda una sola tarjeta centrada, sin el panel de texto de marca, y el sello superior es el zorro de Zorro Tech.
- Verificación local: `db:guard`, `tsc --noEmit`, `eslint .`, `vitest run` (2049/2049), `next build`, `/api/health` 200, `/tareas` y `/login` servidos por el build nuevo.
- Estas correcciones requieren redespliegue en `crm.lumarketing.digital` para que el bundle y las puertas de esquema estén activas en producción.

## Tareas, expedientes y colores de fichas

- El módulo Tareas permite crear tareas desde su propia pantalla: proyecto, título, descripción, responsable, prioridad, estado y fecha límite. Usa la misma puerta `POST /api/projects/{id}/tasks` que Proyectos.
- El panel de un expediente se abre arriba del listado y hace scroll al inicio al seleccionarlo, en vez de quedar al final de la página.
- Las tarjetas del pipeline diferencian conceptos por color: canal con color y punto propios, seguimiento con verde/naranja/rojo/gris, y las columnas conservan su color por etapa.
- Archivos tocados: `src/components/tasks/new-task-dialog.tsx` (nuevo), `src/components/tasks/tasks-client.tsx`, `src/components/expedientes/expedientes-client.tsx`, `src/components/pipeline/pipeline-client.tsx`.
- Verificación: `tsc --noEmit`, `eslint .`, `vitest run` (2049/2049) y `next build` OK.

## Módulos configurables en el panel

- Ajustes → Módulos del panel permite activar/desactivar las rutas registradas, renombrarlas y ocultar los encabezados de sección. Los cambios se guardan por organización dentro de `organization.metadata.navPreferences`.
- La configuración se aplica al lateral, a los breadcrumbs y al buscador ⌘K. Se conserva Ajustes siempre visible para evitar que el propietario se bloquee fuera del panel; Citas se muestra deshabilitada si la agenda no existe en esa instancia.
- Solo el propietario puede modificar preferencias. Se puede restablecer el menú predeterminado.
- Archivos tocados: `src/config/nav.ts`, `src/server/nav-preferences.ts` (nuevo), `src/app/api/settings/modules/route.ts` (nuevo), `src/app/(app)/settings/modules/page.tsx` (nuevo), `src/components/settings/modules-settings-client.tsx` (nuevo), `src/components/settings/settings-nav.tsx`, `src/app/(app)/layout.tsx`, `src/components/app-shell.tsx`, `src/components/app-nav.tsx`, `src/components/app-header.tsx`, `src/components/command-palette.tsx`, `tests/unit/nav-preferences.test.ts` (nuevo).
- Verificación: `tsc --noEmit`, `eslint .`, `vitest run` (2052/2052) y `next build` OK.

## Inventario configurable: productos o propiedades

- Ajustes → Inventario permite elegir Productos, Propiedades o Productos y propiedades; se guarda por organización en `organization.metadata.inventorySettings`.
- El modo Productos oculta filtros y campos inmobiliarios (operación, tipo de propiedad, financiamiento, ubicación, recámaras, baños, autos y superficie), y muestra existencias y retorno de costos. El modo Propiedades muestra esos filtros/campos y no monta `ProductCosts`. El modo mixto conserva ambos flujos; el cotizador compacto sigue mostrando solo productos.
- En modo Productos, las tarjetas muestran costo y retorno/margen solo cuando existe receta; la ficha de propiedad no monta ni muestra esos cálculos.
- Los datos se conservan al cambiar el modo; solo cambia la vista. Al cambiar una ficha de propiedad a producto se limpian las claves inmobiliarias estandarizadas para que no queden conceptos ocultos.
- Archivos tocados: `src/lib/inventory-settings.ts` (nuevo), `src/server/catalog/inventory-settings.ts` (nuevo), `src/app/api/settings/inventory/route.ts` (nuevo), `src/app/(app)/settings/inventory/page.tsx` (nuevo), `src/components/settings/inventory-settings-client.tsx` (nuevo), `src/components/settings/settings-nav.tsx`, `src/app/(app)/catalog/page.tsx`, `src/components/catalog/catalog-client.tsx`, `tests/unit/inventory-mode.test.ts` (nuevo), `tests/unit/catalog-costs-ui.test.ts`.

## Expedientes y clasificación Cliente/Prospecto

- Se añade `ensureExpedientesSchema()` antes de leer/crear/borrar expedientes y documentos; crea idempotentemente tablas e índices 0095/0096 si el despliegue no aplicó las migraciones.
- El historial carga contratos, clientes y expedientes de forma independiente; un fallo de una fuente ya no bloquea las otras ni el alta de expedientes. Los errores del alta se muestran dentro de la tarjeta.
- Cambiar la etiqueta Cliente/Prospecto mueve todas las oportunidades activas del contacto al pipeline correspondiente; así no quedan tarjetas del mismo contacto en ambos tableros.
- Archivos tocados: `src/server/expedientes/schema.ts` (nuevo), rutas `/api/expedientes*`, `src/server/leads/contact-pipeline.ts`.
- Verificación: `tsc --noEmit`, `eslint .`, `vitest run` (2055/2055) y `next build` OK.

## Últimos ajustes integrados

- **Notas:** el editor agrega cada nota en `contact_note` como un evento separado; la ficha y el editor muestran historial ascendente con fecha, origen y mensaje. El campo ya no vuelve a guardar el texto concatenado.
- **Crédito/Balance:** contratos y cargos se vinculan a contactos reales; los contratos aceptan propiedad inmobiliaria. Se asegura `rental_contract`/`charge.rental_contract_id` si falta el esquema y los cargos heredan el contacto del contrato.
- **Copiloto:** consulta todas las fuentes de negocio del tenant (incluidos inventario, rentas, expedientes, proveedores, sucursales y ofertas) en modo read-only. Ya no consulta tablas de credenciales, secretos ni tokens.
- **Dashboard:** `Prospectos nuevos` cuenta contactos prospecto creados en el período, no clientes convertidos; el valor del pipeline de cotizaciones incluye todas las cotizaciones vigentes, no solo las creadas durante el período. Agregados KPIs de ofertas.
- **Expedientes:** carpetas jerárquicas `Padre/Subcarpeta`, creación explícita de subcarpetas y documentos dentro de ellas. Se muestra una falla de contratos/clientes de forma degradada sin bloquear el alta de expedientes; «Contratos» se presenta como «Generales».
- **Ofertas:** nuevo módulo `/ofertas` con vínculo a cliente/prospecto, propiedad y asesor; folio generado, precio publicado, oferta inicial, contraofertas, aceptación/rechazo, historial cronológico y PDF descargable.
- **Búsqueda global:** ⌘K busca módulos y registros de clientes, pipeline, inventario, proyectos, tareas, cotizaciones, expedientes, proveedores, créditos y ofertas; acepta subcadenas y coincidencias por letras.
- **Inventario:** modos por organización Productos / Propiedades / Ambos; el código `LMK-…` se asigna automáticamente, y las fotos seleccionadas durante el alta se cargan después de crear la ficha sin pedir cerrar/reabrir. El retorno de costos aparece solo para productos; estados de inventario usan colores distintos.
- Archivos principales tocados: `src/server/copilot-context.ts`, `src/server/offers/*`, `src/app/api/ofertas/*`, `src/components/offers/offers-client.tsx`, `src/app/api/search/route.ts`, `src/components/command-palette.tsx`, `src/server/expedientes/folders.ts`, `src/app/api/expedientes/carpetas/route.ts`, `src/components/expedientes/expedientes-client.tsx`, `src/server/rentas/schema.ts`, `src/server/rentas/service.ts`, `src/components/finance/rentas-client.tsx`, `src/lib/catalog/code.ts`, `src/components/catalog/catalog-client.tsx`, `src/app/api/contacts/[id]/notes/route.ts`, `src/components/contacts/contacts-client.tsx`, `src/server/dashboard/{metrics,query}.ts`, `src/components/dashboard/dashboard-client.tsx`.
- Verificación local: `db:guard`, `tsc --noEmit`, `eslint .`, `vitest run` (2059/2059) y `next build` OK.

## Ofertas, Copiloto, búsqueda y relaciones comerciales

- **Ofertas**: módulo `/ofertas`, con folio `OFR-*`, cliente/prospecto, propiedad, asesor, oferta inicial, contraofertas y eventos de aceptación/rechazo. Cada oferta descarga PDF cronológico; el Dashboard agrega conteo y monto en negociación. Migración `0099_property_offers.sql` y runtime schema idempotente.
- **Copiloto**: se fuerza el acceso de solo lectura a todas las fuentes de negocio de la organización y se excluyen tablas de credenciales/secrets. Agregadas fuentes de inventario, rentas, ofertas, expedientes, proveedores y sucursales; el pipeline aporta oportunidades activas y nuevas de la semana.
- **Búsqueda global**: ⌘K incluye módulos y registros (contactos, leads, inventario, proyectos, tareas, cotizaciones, expedientes, proveedores, rentas y ofertas); admite subcadenas y coincidencia de letras, con enlaces a búsquedas/fichas.
- **Subcarpetas**: `expediente_folder` mantiene carpetas vacías y jerarquía `Padre/Subcarpeta`; los PDF se guardan con la ruta seleccionada. Migración `0098_expediente_carpetas.sql`.
- **Notas**: el editor agrega notas como entradas separadas de `contact_note`; el historial se consulta en orden cronológico y conserva notas heredadas.
- **Crédito y Balance**: contratos requieren cliente/prospecto real y pueden vincular propiedad. La cartera enseña nombres reales de cliente y propiedad; cargos manuales se vinculan al contacto o contrato.
- **Dashboard**: KPI de nuevos prospectos usa leads/contactos sin estado de cliente; pipeline de cotizaciones refleja todas las cotizaciones vigentes, y el funnel/cierre se basa en leads/eventos comerciales. Se muestran métricas de ofertas.
- **Inventario**: modo por organización Productos/Propiedades/Ambos; código `LMK-*` automático y fotos seleccionables antes de guardar, con subida justo después de crear la ficha. Costo/margen/retorno solo para productos.
- **Expedientes**: auxiliares de contratos/clientes no bloquean el alta; se suprime el aviso auxiliar de contratos y se cambia la etiqueta visible a «Generales». El panel abre arriba.
- Archivos nuevos principales: `src/app/api/search/route.ts`, `src/components/offers/offers-client.tsx`, `src/server/offers/{schema,service}.ts`, `src/server/expedientes/folders.ts`, `src/app/api/expedientes/carpetas/route.ts`, configuraciones de inventario y pruebas `offers-search`, `expediente-folders`, `contact-notes`.
- Verificación local: `db:guard`, migraciones locales 0098–0099 aplicadas, `tsc --noEmit`, `eslint .`, `vitest run` (2060/2060) y `next build` OK.

## Ofertas, Copiloto, búsqueda y dirección

- **Copiloto:** el chat fuerza lectura de todas las fuentes de negocio de la organización y excluye tablas/valores de credenciales. Incluye inventario, pipeline, contactos, conversaciones, notas, cotizaciones, finanzas, agenda, proyectos/tareas, rentas, expedientes, proveedores, sucursales y ofertas. `copilot_settings` se presenta como «Todo el sistema».
- **Dashboard:** «Prospectos nuevos» cuenta prospectos nuevos, no clientes convertidos; el pipeline de cotizaciones suma borradores y enviadas vigentes de cualquier período; el funnel y velocidad se basan en leads/eventos de pipeline. Se agregan ofertas en negociación y monto vigente.
- **Crédito/Balance:** contratos y cargos se vinculan a contacto y propiedad reales; el arrendatario se obtiene del cliente/prospecto seleccionado. `ensureRentasSchema()` repara tablas/columna 0094 si faltan.
- **Expedientes:** carpetas vacías y subcarpetas con ruta `Padre/Subcarpeta` quedan persistidas; los documentos pertenecen a la carpeta seleccionada. Se muestra «Generales» en lugar de «Contratos»; fallos auxiliares de contratos/clientes no bloquean el alta y el alta presenta su propio error.
- **Ofertas:** nuevo módulo comercial con folio automático, asesor, cliente/prospecto, propiedad, oferta inicial, contraofertas y eventos de aceptación/rechazo; descarga PDF cronológico. Migración `0099_property_offers.sql`.
- **Búsqueda global:** ⌘K consulta rutas y registros de contactos, leads, inventario, proyectos, tareas, cotizaciones, expedientes, proveedores, rentas y ofertas; tolera subcadenas y letras en secuencia y lleva al módulo con consulta.
- **Inventario:** el modo por organización separa Productos / Propiedades / Ambos. Productos oculta campos/filtros inmobiliarios y muestra existencias y retorno; propiedades no usa costos de producción. Códigos `LMK-*` automáticos y fotos seleccionables durante el alta, subidas tras crear la ficha.
- **Notas:** editor de cliente agrega cada mensaje como fila independiente; el historial se ordena cronológicamente y muestra fecha y origen. El agente ya reemplaza la nota de contacto por la última en vez de concatenar un bloque.
- **Archivos nuevos principales:** `src/server/offers/*`, `src/app/api/ofertas/*`, `src/components/offers/offers-client.tsx`, `src/app/api/search/route.ts`, `src/server/expedientes/folders.ts`, `src/app/api/expedientes/carpetas/route.ts`, `src/server/rentas/schema.ts`, `src/server/catalog/code.ts`, `src/server/catalog/inventory-settings.ts`, y pruebas de notas, carpetas, ofertas/búsqueda e inventario.
- **Verificación:** `db:guard`, `tsc --noEmit`, `eslint .`, `vitest run` (2062/2062) y `next build` OK; migraciones 0098 y 0099 aplicadas en la BD local.

## Monitoreo y Conexión Web (Multi-Instancia)

- Módulo opcional tras `GLOBAL_CHANNEL`: panel `/settings/monitoreo-web`, API `/api/lumark-connect/v1/{global-channel/inventory,team,clients,contacts}` y migración `0145_global_channel.sql`. Decisión en `docs/adr-003-canal-web-multi-instancia.md`.
- Los datos del formulario web se guardan en la ficha del cliente y en una nota; no hay columnas nuevas en Clientes.
- Verificación: `db:guard`, `typecheck`, `build`, `test:e2e:global-channel` OK. `test` y `lint` conservan los fallos que ya tenía `main` (4 pruebas de WordPress Connect y 1 aviso en `connect-user-session.test.ts`).

## Conflictos

(sin conflictos)

## Decisiones y ambigüedades

- Renta + Balance se interpretan como un único módulo "Rentas y Balance" con pestañas internas: Rentas / Balance / Resumen. Cada renta debe reflejarse en el balance.
- "Reportes" no existía como módulo: se interpretó como la pantalla huérfana `/analytics` y se integró en Dashboard como pestaña "Reportes". `/commercial` y `/inteligencia` se conservan porque son módulos operativos distintos, no informes.
- "Propiedades" no existía como módulo: se interpretó que debía unificarse en el inventario existente con `tipo=inmueble`, en vez de crear un módulo paralelo.
- "Copiloto" se eliminó temporalmente y luego se restauró a petición del propietario: vuelve a estar en el menú, la cabecera y como módulo de chat, además de su configuración en Ajustes.
- No existía un módulo "Roles" ni "RBAC" separado: solo `owner`/`member` en la sesión. Se agrupó la vista de roles y permisos dentro de Ajustes sin cambiar las reglas de autorización.
- Se decidió permitir borrar también las etapas terminales (`won`/`lost`) porque la petición pedía poder eliminar cualquier etapa; la reasignación usa el mismo mecanismo auditado que el resto. Quien quiera mantener anclas debe recrearlas con `kind=won`/`lost`.
- El "calendario vinculado a Google" se interpretó como Citas (conector Google del negocio). CalTodo/Pendientes se eliminó aunque también podía subir tareas a Google, porque era una agenda de tareas paralela; la sincronización de tareas de proyecto se conservó.
- SMS y llamadas no se agregaron al catálogo porque no hay proveedor ni adaptador en el repositorio: se prefiere pedir la decisión de proveedor antes que publicar un canal que no puede enviar ni recibir.
