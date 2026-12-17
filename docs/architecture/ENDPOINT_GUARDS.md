# Endpoints revisados — autenticación, autorización y tenant

> Estado: auditoría aplicada sobre `f6a87c9`. No se cambiaron rutas, códigos de estado ni formas de respuesta. No se modificó la matriz de permisos ni se crearon roles.
> Los mecanismos centralizados usados son `withAuth`, `withPermission`, `withBusinessContext`, `authorizeResource`, `authorizeContact`, `authorizationScope`, `authorizeManagerRole`, `parseBody`, `scoped` y `apiError`.

## Convenciones aplicadas

- **Identidad:** `requireSession()` (cookie de Better Auth) Resuelve usuario y organización activa confirmando la membresía en BD; `withBusinessContext` la vuelve a confirmar y rechaza un `organizationId` del cliente que no coincida.
- **Permisos:** `PERMISSION_MATRIX` sigue siendo la única fuente. `authorizationScope` deriva listas «all/assigned/denied»; `authorizeResource` combina permiso con propiedad del recurso y empresa activa; `authorizeManagerRole` centraliza las operaciones reservadas a owner/admin.
- **Entradas:** Zod con `parseBody` o esquemas locales; el negocio nunca se toma del body/query.
- **Tenant:** `scoped()` en cada consulta y `getVisiblePipeline` antes de usar una clave de pipeline del cliente.
- **Errores:** `apiError` para `{ error: { code, message } }`; se conservan los códigos y mensajes públicos anteriores.

## Contactos

| Endpoint | Verificación aplicada | Contrato |
|---|---|---|
| `GET /api/contacts` | `withBusinessContext("contacts:access")` + `authorizationScope("contacts:read")` | `{ contacts }` 200; 401/403 sin sesión/permiso |
| `POST /api/contacts` | contexto + `parseBody` + `authorizationScope("contacts:write")` + `authorizeResource` para asignación + `authorizeContact("create")` | `{ contact, lead, draft }` 201; 403 al asignar a otro |
| `GET/PATCH/DELETE /api/contacts/[id]` | contexto + `authorizeContact("read/update/delete")`, `authorizeResource` para reasignación | mismos 200/404/403 que antes |
| `GET/POST /api/contacts/[id]/notes` | contexto + `authorizeContact("read/update")` | `{ notes }` 200; nota creada 201; 404 si el contacto es ajeno |
| `GET /api/contacts/[id]/notes/[noteId]/attachments/[attachmentId]` | contexto + `authorizeContact("read")` + filtros tenant | bytes del archivo; 404 si no pertenece al tenant |
| `GET /api/contacts/export` | contexto + `authorizeResource(..., managersOnly)` | CSV con las mismas columnas; 403 para member |
| `POST /api/contacts/import` | contexto + `authorizeResource(..., managersOnly)` + `parseBody(importSchema)` | `{ imported, skipped, errors }`; 403 para member |

## Conversaciones

| Endpoint | Verificación aplicada | Contrato |
|---|---|---|
| `GET /api/conversations` | `withBusinessContext("conversations:access")` + `authorizationScope("conversations:read")` + `isChannel`/`apiError` | `{ conversations }` 200; `invalid_channel` 400 |
| `PATCH /api/conversations/[id]` | contexto + ámbito de lectura + `authorizeResource("conversations:write")` | `{ conversation }`; 404 si es ajena |
| `GET /api/conversations/[id]/messages` | contexto + ámbito de lectura | `{ messages }` 200 |
| `POST /api/conversations/[id]/messages` | contexto + ámbito + `authorizeResource("conversations:write")` + `parseBody` | `{ messageId }`; mapa `SendError` sin cambios |
| `POST /api/conversations/[id]/messages/media` | contexto + ámbito + `authorizeResource("conversations:write")` + validación `content-length` antes de `formData` | `{ messageId }` 201; 413/415/422 sin cambios |
| `GET /api/conversations/unread` | contexto + `authorizationScope("conversations:read")` | `{ unread }` 200 |

## Pipelines

| Endpoint | Verificación aplicada | Contrato |
|---|---|---|
| `GET/POST/DELETE /api/pipelines` | `withAuth`; writes con `authorizeManagerRole` | `{ pipelines }`, pipeline creado 201, archivado 200; 403 para member |
| `GET /api/pipeline/board` | `withAuth` + `getVisiblePipeline` + `scoped` | tablero con la misma forma |
| `POST /api/pipeline/leads` | `withAuth` + `parseBody` + `getVisiblePipeline` + `canAccessAssignedRecord` + `scoped` | lead 201; 404/409/422 sin cambios |
| `PATCH/DELETE /api/pipeline/leads/[id]` | `withAuth` + `parseBody` + `authorizeManagerRole` para mover entre pipelines/archivar + propiedad del registro | `{ lead }` 200; `{ archived: true }` 200 |
| `GET/POST /api/pipeline/stages` | `withAuth` + clave visible desde BD + `authorizeManagerRole` en POST | `{ stages }` 200; etapa 201 |
| `PATCH/DELETE /api/pipeline/stages/[id]` | `withAuth` + `loadContext` tenant/visible + `authorizeManagerRole` | mismos códigos, incluidos `last_stage` y `stage_has_leads` |
| `POST /api/pipeline/stages/reorder` | `withAuth` + `parseBody` + pipeline visible + `authorizeManagerRole` | `{ pipeline, stages }` 200 |
| `GET /api/pipeline/stats` | `withAuth` + `getVisiblePipeline` + `scoped` | métricas con la misma forma |

## Pruebas

`tests/unit/endpoint-guards-unauthorized.test.ts` cubre sin sesión (401), `organizationId` cruzado (403 `cross_organization`) y operación administrativa de pipeline intentada por `member` (403).
`tests/unit/contacts-permissions.test.ts` cubre recursos ajenos: `member` ve solo sus contactos, no lee ni actualiza la ficha de otro asesor, no reasigna ni elimina, y un rol sin permiso recibe 403.

## Límites

Esta revisión no creó nuevos permisos, no cambió estados de respuesta documentados ni modificó la lógica de negocio de servicios. Sí añadió un esquema (`business_audit_log`, `0134`). El trabajo posterior también revisó rutas de ajustes (equipo, integraciones, webhooks y WhatsApp/Zernio) para el vault de credenciales (`specs/026`); el resto de rutas fuera de estos dominios mantuvo sus guardas anteriores.
