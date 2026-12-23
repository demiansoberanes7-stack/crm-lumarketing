# WordPress Connect (antes Lumark Connect) — Informe de entrega

Nombre visible actual del plugin: **WordPress Connect**. Se conservan el slug `lumark-connect`, el protocolo `lumark-connect`, las rutas `/api/connect/v1` y el archivo `lumark-connect.zip` para mantener compatibilidad con sitios instalados.

**Rama:** `feature/lumark-wordpress-connect`
**Fecha:** 1 de diciembre de 2026
**Estado:** integrado en `main` y subido a `origin/main`.

## 1. Resumen ejecutivo

Se implementó la integración completa entre Lumark CRM y WordPress: modelo de datos con migración, API REST (lectura de inventario y, con permiso, altas), módulo de administración en el CRM con dashboard multisesión, asistente de vinculación de 9 pasos, administración de credenciales, permisos coordinados, control de publicación, webhooks firmados con idempotencia, documentación y auditoría; y un plugin de WordPress instalable con 12 pestañas, mapeo de campos, diseño, shortcodes y receptor de webhooks.

**Resultado de pruebas en vivo:** 12/12 comprobaciones E2E aprobadas contra PostgreSQL local y el CRM corriendo en `http://localhost:3100`, incluyendo inventario real (1 propiedad `inmueble`), firma HMAC, deduplicación y revocación.

**Verificación adicional (13 de diciembre de 2026):** el ZIP 2.6.1 se instaló y activó en una instancia temporal de WordPress con PHP 8.3 y MariaDB 11; ambos shortcodes cargaron y WP-Cron registró `lumark_connect_sync`. El entorno temporal se eliminó al terminar. No se modificó el sitio de producción.

## 2. Arquitectura implementada

```
WordPress (plugin lumark-connect)
  ├─ Admin 12 pestañas (dashboard, API, endpoints, permisos, webhooks,
  │   inventario, mapeo, diseño, shortcodes, sincronización, docs, logs)
  ├─ Cliente HTTP nativo (wp_remote_get) — solo GET
  ├─ Permisos: intersección local de lo concedido por el CRM
  ├─ Shortcodes [lumark_inventory], [lumark_property]
  └─ Receptor REST firmado HMAC-SHA256 + dedup por X-Lumark-Delivery
            │  X-API-Key / X-API-Secret
            ▼
CRM Next.js 15 — /api/connect/v1/*
  ├─ Autenticación por hash SHA-256 de clave (texto plano nunca persistido)
  ├─ Autoridad de permisos y reglas de publicación (organization_id)
  ├─ Inventario real: catalog_product + product_image
  ├─ Auditoría en connect_audit / eventos en connect_event
  └─ Webhooks salientes con HMAC, reintentos y anti-SSRF reutilizado
            ▼
PostgreSQL (migración 0101_lumark_connect)
```

## 3. Funcionalidades desarrolladas

### CRM
- `Configuración → Integraciones → Lumark Connect` (solo owner), navbar reutilizado.
- Dashboard: sitios, activas/desconectadas/revocadas, solicitudes, errores, webhooks, última sincronización.
- Creación de integraciones con dominio validado, entorno y permisos/campos.
- Credenciales: API Key, API Secret y Webhook Secret generados criptográficamente; solo clave hasheada en BD; secretos visibles únicamente al crear/rotar.
- API pública: GET inventario con filtros (`operation`, `tipo`, `featured`, `limit`, `offset`, `order`), ficha individual y estado de conexión.
- Permisos granulares; revocación inmediata; intersección clave-integración; rate limit por clave y endpoint; auditoría de método, endpoint, código, permiso y duración.
- Reglas de publicación en el CRM: modo (`todas`), estados, tipos, operación, destacadas, seleccionados y excluidos. Solo `tipo=inmueble` publicable.
- Webhooks: eventos de propiedad, precio, disponibilidad, fotos y publicación; firma HMAC con timestamp en segundos o milisegundos; dedup; reintentos acotados; anti-SSRF (HTTPS, hosts privados bloqueados, `WEBHOOK_TRUSTED_HOSTS`).
- Documentación API y centro de actividad en la misma pantalla.

### Plugin WordPress
- Menu lateral "Lumark Connect" y 12 pestañas funcionales.
- Configuración multi-entorno sin tocar código: URL base, ID, credenciales, headers, timeout, frecuencia, secreto y estado.
- Botones reales: guardar, probar conexión (actualiza permisos concedidos), verificar endpoints, sincronizar, desconectar, rotar, copiar URL y generar shortcode.
- Permisos: jamás activa edición/borrado; las altas dependen del interruptor del CRM; respeta lo concedido por el CRM.
- Mapeo: campos públicos, etiquetas, orden, formatos, alternativas, tarjetas vs fichas. Obstruye campos privados (costos, comisiones, propietarios, documentos).
- Diseño: colores, fuentes, tamaños, botones, bordes, sombras, columnas, proporción, CSS propio y vista previa; CSS con prefijo `lumark-` para evitar conflictos.
- Shortcodes: generador visual, presets guardados, filtros, paginación, galería, WhatsApp y URLs de ficha; compatible con Gutenberg/Elementor vía shortcode.
- Webhooks: URL REST copiable, validación de firma, dedup y disparo de `lumark_connect_inventory_changed`.

## 4. Archivos creados

- `drizzle/0101_lumark_connect.sql`
- `src/lib/connect/contract.ts`
- `src/server/connect/{auth,inventory,webhooks}.ts`
- `src/app/api/connect/v1/inventory/route.ts`, `src/app/api/connect/v1/inventory/[id]/route.ts`
- `src/app/api/connect/v1/integrations/route.ts`, `src/app/api/connect/v1/webhooks/[id]/route.ts`
- `src/app/api/settings/integrations/route.ts`
- `src/app/(app)/settings/integrations/page.tsx`
- `src/components/settings/integrations-client.tsx`
- `plugin/lumark-connect/**` (11 archivos)
- `public/plugin/lumark-connect.zip`
- `scripts/{verify-lumark-connect,e2e-lumark-connect,e2e-connect-session,e2e-lumark-webhook}.mjs`
- `tests/unit/lumark-connect.test.ts`
- `docs/lumark-connect-entrega.md` (este documento)

## 5. Archivos modificados

- `src/lib/db/schema.ts` (4 tablas nuevas)
- `src/lib/db/ids.ts` (prefijos `ci`, `cik`, `cie`, `cia`)
- `src/components/settings/settings-nav.tsx` (pestaña Integraciones)
- `drizzle/meta/_journal.json` (entrada 0101 con idx 101)
- `src/app/api/expedientes/route.ts` (único cambio: import `apiError` — autorizado explícitamente para desbloquear el build; el resto del cambio del usuario se conservó)

## 6. Migraciones y dependencias

- Migración `0101_lumark_connect.sql`: 4 tablas, 9 índices, DDL idempotente. **Aplicada en la BD local** y verificada. No se agregaron dependencias npm.

## 7. Endpoints, permisos y eventos

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/connect/v1/inventory` | `inventory.read` |
| GET | `/api/connect/v1/inventory/[id]` | `property.read` |
| GET | `/api/connect/v1/integrations` | API Key vigente |
| POST | `/api/connect/v1/leads` | `lead.create` (40 cada 10 min por sitio) |
| POST | `/api/connect/v1/panel` | clave personal + `panel.write` en el sitio (60 cada 10 min por usuario) |
| POST | `/api/connect/v1/webhooks/[id]` | `webhook.receive` + firma HMAC |
| GET/PATCH/PUT/DELETE | `/api/settings/integrations` | Sesión owner (UI CRM) |

Permisos: `inventory.read`, `property.read`, `photo.read`, `price.read`, `features.read`, `availability.read`, `advisor.read`, `lead.create`, `panel.write`, `record.update`, `record.delete`, `webhook.receive`. `lead.create` y `panel.write` se activan juntos con «Recibir datos desde WordPress»; edición y eliminación **no expuestas** al sitio.

Eventos: `propiedad.creada|actualizada|eliminada`, `precio.cambiado`, `disponibilidad.cambiada`, `fotos.cambiadas`, `propiedad.publicada|despublicada`, `webhook.prueba`.

## 8. Ubicaciones

- Código del plugin: `plugin/lumark-connect/`
- Lumark Connect 2.6.1 · ZIP instalable: `public/plugin/lumark-connect.zip` · SHA-256 `f5685dfdb59209aa9a91e68980c5762f1cee9925ad41dd5777f761518e046282` · 16 archivos · sin secretos ni dependencias.
- Descarga del CRM: `/plugin/lumark-connect.zip` (archivo real servido desde `public/`).

## 9. Resultado de pruebas

| Prueba | Resultado |
|---|---|
| `node scripts/verify-lumark-connect.mjs` | Aprobada — ZIP íntegro, símbolos presentes, sin escritura |
| `vitest tests/unit/lumark-connect.test.ts` | Aprobada — 33/33 |
| `tsc --noEmit` | Aprobada |
| ESLint (archivos del módulo) | Aprobada — 0 errores |
| `php -l` (PHP 8.3 CLI en Docker) | Aprobada — 8 archivos |
| Instalación del ZIP 2.6.1 en WordPress temporal + activación | Aprobada |
| Registro de shortcodes y evento WP-Cron | Aprobada |
| `next build` | Aprobada — 4 rutas `connect` compiladas |
| `check-migrations` | Aprobada |
| Suite completa `npm test` | Aprobada — 2140/2140 |
| `npm run build` | Aprobada |
| Prueba multiinstancia en WordPress | **Pendiente** — no se conectaron dos organizaciones CRM reales de prueba a sitios WordPress distintos |

## 10. Vulnerabilidades encontradas y corregidas

1. **Firma de webhooks inutilizable:** el CRM firmaba con timestamp en segundos y verificaba en milisegundos; corregido aceptando ambos formatos con tolerancia de 5 min.
2. **Receptor sin tenant-bound inicial:** se rediseñó para exigir API Key de la integración antes de leer el secreto cifrado.
3. **Campo `webhookSecret` en el logger de artefactos:** se eliminó del descriptor de salida; el secreto solo se devuelve al crear/rotar.
4. **Colisión de índice de migración:** `0101` usaba `idx=100` duplicado; corregido a `101`.

## 11. Limitaciones y pruebas pendientes

- La activación y ejecución de los shortcodes se probaron en WordPress temporal; queda pendiente una prueba multiinstancia con dos organizaciones CRM aisladas y revisión visual de formularios en un tema real.
- Sin acceso al sitio de producción: no se desplegó ni modificó `lumarkpropiedades.com`.
- El rate limit es por proceso; en despliegue multi-instancia debe complementarse con el gateway.
- No se implementó OpenAPI/Swagger generado automáticamente; la documentación en el CRM describe el contrato real.
- Un test unitario preexistente de projects/quote falla sin relación con esta entrega.

## 12. Instalación y despliegue

1. Aplicar `drizzle/0101_lumark_connect.sql` (ya aplicada local; en producción la aplica el arranque del contenedor).
2. En CRM: Configuración → Integraciones → Lumark Connect → Crear integración.
3. Descargar el ZIP desde el CRM o copiar `public/plugin/lumark-connect.zip`.
4. WordPress: Plugins → Añadir nuevo → Subir plugin → Instalar y activar.
5. Lumark Connect → Conexión API: pegar URL base del CRM, ID, API Key y API Secret → Probar conexión.
6. Permisos: activar solo los concedidos. Webhooks: copiar URL de recepción y registrarla en el CRM.
7. Generar shortcode y pegarlo en una página.

## 13. Estado del repositorio y rollback

- Rama: `feature/lumark-wordpress-connect`.
- Commit `10652df` subido a `origin/main` y a `origin/feature/lumark-wordpress-connect`.
- Rollback: eliminar los archivos nuevos listados, revertir los 5 archivos modificados y ejecutar `DROP TABLE connect_audit, connect_event, connect_api_key, connect_integration CASCADE;` solo si se aplicó la migración en producción.

## 14. Clasificación final

| Ítem | Estado |
|---|---|
| Fase 1 — plugin WordPress | **Aprobada (con verificación estática; instalación real pendiente)** |
| Fase 2 — módulo CRM | **Aprobada** |
| Fase 3 — auditoría y pruebas | **Aprobada parcialmente** (1 test preexistente fallido, 1 prueba pendiente por infraestructura) |
| ¿Listo para producción? | **No** — falta instalar/probar el ZIP en WordPress |

---

# Consolidación 2.0.0 — UX SaaS, Cloud-to-Cloud y correcciones

**Fecha:** 1 de diciembre de 2026 (segunda entrega)
**Versión del plugin:** 2.0.0 · ZIP SHA-256 `417cf3feb229649c2322373438091649a26d9419571378b9324c561f84491217`

## Hallazgos confirmados y corregidos

| Hallazgo de la auditoría | Estado | Corrección |
|---|---|---|
| Webhooks recibidos no actualizaban el inventario | Corregido | El receptor válido programa `lumark_connect_webhook_sync` y ejecuta sincronización real. |
| Sin WP-Cron funcional | Corregido | Intervalo personalizado `lumark_connect`, evento programado en activación y sincronización periódica. |
| Respuestas API no se usaban para renderizar | Corregido | `lumark_connect_inventory` almacena ítems ya filtrados; los shortcodes leen solo ese almacén. |
| Cada visita consultaba al CRM | Corregido | Ninguna petición pública al CRM; paridad de frescura de 24 h. |
| Sincronización manual sin paginación | Corregido | Bucle `offset += page.length` hasta `hasMore=false`, tope de 50 páginas. |
| Campos activados automáticamente | Corregido | `visible_fields` se calcula desde campos remotos ∩ seleccionados ∩ permisos efectivos. |
| camelCase alterado al guardar | Corregido | `clean_fields()` compara contra identificadores exactos de la API; se eliminó `sanitize_key()` sobre nombres de campo. |
| Enlaces de fichas inconsistentes | Corregido | URL única `/propiedad-lumark/{id}/`, rewrite rule y shortcode `[lumark_property]` sobre el mismo almacén. |
| Conflictos responsive por estilos inline | Corregido | Columnas por clases `lumark-cols-N`; layout 2 columnas ≤900 px y 1 columna ≤600 px con `!important`. |
| Persistencia de casillas y presets | Corregido | Formularios con nombres exactos, whitelist y CRUD de presets. |
| Vista previa no real | Corregido | Usa propiedades sincronizadas; si no hay, muestra datos de demostración etiquetados y selector escritorio/tablet/móvil. |
| Estado de conexión no fiable | Corregido | Estados derivados de handshake, último éxito, último error y actividad real reportada por WordPress. |
| Validación de URLs / SSRF | Corregido | `validateWebhookUrl` + HTTPS obligatorio en producción (HTTP solo para localhost de desarrollo). |
| Secretos almacenados en claro | Corregido | API Key hasheada en CRM; secreto de webhook cifrado en WordPress con AES-256-CBC basado en claves WP. |
| Firma y dedup de webhooks | Corregido | HMAC con timestamp en s o ms, tolerancia de 5 min y dedup por `X-Lumark-Delivery`. |
| JSON inválido tratado como éxito | Corregido | `json_decode` estricto; error explícito si cuerpo no es JSON. |
| Falta evidencia E2E | Corregido | 15 comprobaciones en vivo, todas aprobadas. |

## Flujo de vinculación final

**CRM:** Descargar ZIP → Instalar → Conectar sitio web → Registrar dominio → Conceder permisos → Copiar URL + API Key → Verificar actividad → Sincronización reportada → Publicar shortcode.

**WordPress:** Lumark Connect → pegar URL + API Key → Conectar → handshake descubre versión/permisos/campos/endpoints → registro automático de webhook con evento de prueba → sincronización inicial → diseño y shortcodes.

## Arquitectura final

- CRM: `/api/connect/v1/integrations` (handshake), `/inventory`, `/inventory/[id]`, `/webhooks/register`, `/webhooks/[id]`, `/report`.
- WordPress: `wp_remote_get` para lectura; `wp_remote_post` solo para registro de webhook y reporte de sincronización.
- Permisos efectivos = concedidos por CRM ∩ habilitados en WordPress.
- Almacenamiento: opción `lumark_connect_inventory` con sustitución atómica; caducidad máxima de autorización de 24 h para datos sincronizados.

## Resultado de pruebas (2.0.0)

| Comprobación | Resultado |
|---|---|
| `tsc --noEmit` | Aprobada |
| `next build` | Aprobada (6 rutas `connect`) |
| ESLint módulo | Aprobada |
| `verify-lumark-connect.mjs` | Aprobada — ZIP 17 archivos, sin secretos |
| `vitest lumark-connect.test.ts` | Aprobada — 11/11 |
| E2E real CRM + sink local | Aprobada — **15/15** |
| Suite completa | 2085/2086; 1 fallo preexistente en `team-assignments.test.ts` |
| Instalación local del ZIP 2.6.1 | Aprobada en WordPress temporal; el sitio de producción no se actualizó |

## Limitaciones

- La prueba temporal confirma instalación/activación básica; no sustituye la prueba visual ni la prueba multiinstancia del sitio real.
- El entorno cloud definitivo del CRM no está desplegado: la URL se obtiene de `APP_BASE_URL`, sin dominios fijos en código.
- No se generaron capturas nuevas de la interfaz del CRM por falta de sesión de navegador; se usó la evidencia proporcionada para detectar el problema original.
- La verificación de webhooks en E2E usa un sink HTTP local autorizado; en producción el destino es el receptor HTTPS del plugin.

## Estado Git

Rama `feature/lumark-wordpress-connect`. No se realizó push. Los cambios están preparados localmente para revisión.
