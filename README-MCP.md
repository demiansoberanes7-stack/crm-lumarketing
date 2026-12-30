# Servidor MCP de ARVEO CRM

Permite que un asistente de IA compatible con [MCP](https://modelcontextprotocol.io) (ChatGPT,
Claude, Cursor u otro) trabaje con el CRM en nombre de una persona, sin una integración especial
para cada uno. El asistente ve lo mismo que esa persona ve en el CRM.

**Dirección:** `https://TU-DOMINIO/mcp` (Streamable HTTP, sin sesión). La dirección exacta aparece en
**Ajustes › Mi cuenta › Asistentes de IA**.

## Conectar un asistente

### Con OAuth (recomendado)

1. En el asistente, agrega un conector o servidor MCP remoto y pega la dirección.
2. Se abre el CRM: entra con tu cuenta.
3. Marca lo que podrá hacer. **Enviar mensajes** siempre llega sin marcar.
4. Pulsa «Permitir».

```json
{ "mcpServers": { "arveo-crm": { "url": "https://TU-DOMINIO/mcp" } } }
```

El asistente se identifica con la dirección donde publica sus datos (CIMD). Si solo sabe registrarse
solo (DCR), enciende `MCP_DCR_ENABLED`.

### Con token personal

Para asistentes sin OAuth. En **Ajustes › Mi cuenta › Asistentes de IA › «Mi asistente me pide un
token»**: ponle nombre, elige permisos y vencimiento, y cópialo. Se muestra una sola vez.

```json
{
  "mcpServers": {
    "arveo-crm": {
      "url": "https://TU-DOMINIO/mcp",
      "headers": { "Authorization": "Bearer ${ARVEO_MCP_TOKEN}" }
    }
  }
}
```

Trátalo como una contraseña: no lo pegues en un chat ni en un repositorio.

### Desconectar

En la misma pantalla, «Desconectar» corta el acceso al momento. También se cortan todos al cambiar la
contraseña, al salir la persona del equipo y al suspender el negocio.

### Primera prueba

Pide al asistente: «¿Quién soy en el CRM y qué conversaciones esperan respuesta?». Debe llamar a
`crm_get_current_user` y `crm_list_conversations`. A mano, con el inspector oficial:

```bash
npx @modelcontextprotocol/inspector
```

Elige `Streamable HTTP`, pega la dirección y conecta.

## Permisos

| Permiso | Abre | Quién lo puede dar |
|---|---|---|
| `crm:read` | Consultas | Todos. Un asesor solo ve lo que tiene asignado |
| `crm:write` | Crear y cambiar contactos, notas, tareas y conversaciones | Propietario, con `MCP_WRITE_ENABLED=true` |
| `crm:send` | Enviar mensajes reales | Propietario, con `MCP_SEND_ENABLED=true` |

Sin el permiso, la llamada contesta `403 insufficient_scope` y no se ejecuta nada. El rol se revisa en
cada llamada, no solo al conectar. Los permisos detallados anteriores (`crm.contacts.read`…) siguen
valiendo: [docs/mcp.md](docs/mcp.md).

## Herramientas

| Herramienta | Permiso | Tipo |
|---|---|---|
| `crm_get_current_user` | `crm:read` | Lee |
| `crm_list_conversations`, `crm_get_conversation`, `crm_list_messages` | `crm:read` | Lee |
| `crm_search_contacts`, `crm_get_contact` | `crm:read` | Lee |
| `crm_list_deals`, `crm_list_tasks`, `crm_list_members` | `crm:read` | Lee |
| `list_catalog`, `list_quotes`, `get_commercial_metrics` | `crm:read` | Lee |
| `crm_create_contact`, `crm_update_contact`, `crm_add_note` | `crm:write` | Escribe |
| `crm_update_conversation`, `crm_create_task` | `crm:write` | Escribe |
| `crm_list_message_templates` | `crm:send` | Lee |
| `crm_send_message`, `crm_send_template_message` | `crm:send` | **Envía** |

### Envíos

- Cada envío lleva `idempotency_key`. Repetir la misma no manda otro mensaje, ni a la vez ni después.
- Si no se sabe si el mensaje salió, no se repite solo: hay que revisar la conversación.
- Fuera de las 24 horas de WhatsApp se rechaza el texto libre y se pide una plantilla aprobada.
- Una llamada, una conversación. No hay envíos a varios.
- El chat muestra el mensaje con la marca «Asistente» y `mcp_sent_message` guarda quién lo autorizó.
- Las conversaciones de prueba del Laboratorio no se ven ni reciben envíos.

## Variables

| Variable | Para qué | Sin ella |
|---|---|---|
| `MCP_ENABLED` | `false` apaga todo: `/mcp`, OAuth y la pantalla | Encendido, solo lectura |
| `MCP_WRITE_ENABLED` | `true` permite `crm:write` | Apagado |
| `MCP_SEND_ENABLED` | `true` permite `crm:send` | Apagado |
| `MCP_DCR_ENABLED` | `true` acepta asistentes que se registran solos | Apagado |
| `MCP_DCR_ALLOWED_HOSTS` | A qué dominios pueden regresar esos asistentes | ChatGPT, Claude, Cursor y VS Code |
| `MCP_RATE_LIMIT_PER_MINUTE` | Llamadas por minuto de cada conexión | 60 (120 por persona) |
| `MCP_ALLOWED_ORIGINS` | Páginas web que pueden llamarlo desde el navegador | Ninguna |
| `MCP_RESOURCE_URL`, `MCP_AUTH_BASE_URL`, `MCP_OAUTH_ISSUER` | Direcciones públicas | Salen de `APP_BASE_URL` |
| `MCP_AUDIT_RETENTION_DAYS` | Días que se guarda la bitácora | 180 |

Se cambian en el hosting y necesitan reiniciar la aplicación. Si cambia el dominio del CRM, los
asistentes con OAuth se conectan de nuevo; los tokens personales siguen sirviendo en la dirección nueva.

## En local

```bash
pnpm dev                      # http://localhost:3000/mcp
node scripts/e2e-mcp.mjs      # recorrido completo; requisitos en su encabezado
```

No hay un despliegue aparte: el servidor MCP es parte de la aplicación. `GET /api/health` dice si vive.

## Cómo está hecho

- SDK oficial `@modelcontextprotocol/server` 2.x. Atiende la revisión **2026-07-28** y las anteriores
  (2025-11-25, 2025-06-18, 2025-03-26) en la misma dirección.
- El propio CRM es el servidor de autorización: ya tenía cuentas, roles y pantalla de permiso, así que
  no hay un proveedor externo ni costo nuevo. Código de autorización con PKCE S256, `resource`
  obligatorio, accesos de una hora y renovación de un solo uso.
- Los tokens son aleatorios y se guardan como huella SHA-256. En cada llamada se revisan vigencia,
  recurso, membresía y rol.
- Cada llamada queda en `mcp_action_audit`: persona, asistente, herramienta, resultado y los IDs. De
  textos, nombres y teléfonos solo se guarda cuántos caracteres traían.

## Límites de esta versión

- No hay herramientas para borrar, enviar a varios, cambiar configuración, usuarios ni cobros.
- El CRM no tiene etiquetas: no existe `crm_list_tags`.
- El estado comercial de un chat es la **etapa** de su oportunidad. Un contacto sin oportunidad abierta
  no tiene etapa que mover.
- Un contacto sin teléfono queda como borrador: el pipeline exige teléfono.
- De un archivo adjunto se dan el tipo y el nombre, no el archivo.
- No se envían plantillas con imagen, video o documento, ni con WAHA, que no maneja plantillas.
- Cambiar y enviar es solo del propietario del negocio.
