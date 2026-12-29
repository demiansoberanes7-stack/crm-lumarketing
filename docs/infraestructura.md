# Infraestructura, tareas de fondo y recuperación

Cómo corre el CRM, qué hace cuando nadie lo mira y cómo volver a la normalidad. Lo acompañan
[publicar y regresar](publicar-y-regresar.md), [respaldos](respaldos.md) e
[integraciones](integraciones.md).

## Dónde vive

```mermaid
flowchart TB
  U["Navegador o teléfono"] --> H["Hosting Node.js<br/>un proceso de Next.js"]
  W["Meta, Zernio, sitios web"] --> H
  G["GitHub: main"] -- "publica" --> H
  H --> D[("PostgreSQL 17")]
  H --> M["MEDIA_DIR<br/>fotos y archivos"]
  H --> E["Servicios externos"]
  H -. "respaldo diario, si se conecta" .-> R["Google Drive"]
```

- El hosting puede dormir el proceso si nadie lo visita. Al despertar, las filas siguen donde
  quedaron. `KEEP_AWAKE=on` lo evita si el plan lo permite.
- Puede haber dos procesos a la vez durante unos minutos (al publicar). Por eso todo trabajo se
  toma con turno en la base, no en memoria.
- La salud de proveedores, el rendimiento y los avisos en vivo son por proceso.

## Tareas de fondo

Arrancan en `src/instrumentation.ts`, cada una por separado: si una falla, las demás siguen y
`/api/health` la nombra.

| Tarea | Cada | Fila o tabla | Si se interrumpe |
| --- | --- | --- | --- |
| Mensajes entrantes | 1 s | `inbound_webhook_event` | Turno de 5 min; hasta 8 intentos |
| Agente de IA | 1 s | `agent_turn` | Turno de 5 min; a los 30 min pasa a una persona |
| Notas de voz | 1 s | `voice_transcription` | Turno de 3 min; reintentos a 3, 10 y 30 s |
| Envíos masivos | 2 s | `broadcast_recipient` | Se recupera a los 5 min |
| Automatizaciones | 5 s | `automation_execution` | Se recupera a los 10 min |
| Notificaciones | 10 s | `app_event`, `notification_delivery` | Reintento con espera |
| Webhooks de salida | 15 s | `outbound_delivery` | Reintentos a 15 s, 1 min y 5 min |
| Publicaciones en redes | 20 s | `social_post` | Retoma lo pendiente |
| Formularios de Meta, reparto | 2 min | sus tablas | La siguiente vuelta |
| Correo, Mercado Libre | 3 min | sus tablas | La siguiente vuelta |
| Agenda, Google Business, comentarios | 5 min | sus tablas | La siguiente vuelta |
| Meta Ads | 15 min | métricas de anuncios | La siguiente vuelta |
| Públicos de Meta | 1 h | segmentos | La siguiente vuelta |
| Respaldos | 1 h | `saas_backup_job` | Reintento a las 6 h |

## Flujos

### Autenticación

```mermaid
flowchart LR
  L["Correo y contraseña"] --> T{"¿Más de 10 intentos<br/>en 10 minutos?"}
  T -- sí --> B["Espera"]
  T -- no --> A["Better Auth"]
  A --> S["Sesión en la base<br/>cookie segura"]
  S --> R["withAuth, withPermission, withOwner"]
  R --> O["scoped(): solo su negocio"]
```

### Mensaje con respuesta de IA

```mermaid
flowchart LR
  I["Mensaje guardado"] --> Q["agent_turn"]
  Q --> P{"¿IA principal<br/>contesta?"}
  P -- sí --> E["Envía por el mismo canal"]
  P -- no --> B{"¿Hay respaldo<br/>activo?"}
  B -- sí --> E
  B -- no --> H["Pasa a una persona y avisa"]
```

### Cliente a venta

```mermaid
flowchart LR
  C["Contacto<br/>wa_identity"] --> V["Conversación"]
  C --> L["Oportunidad"]
  L --> K["Citas"]
  L --> Z["Cotización"]
  Z --> P["Proyecto y cierre"]
  P --> F["Cobros"]
  A["Campaña o formulario"] --> C
```

El detalle está en [modelo de datos](modelo-datos.md) y [trazabilidad](trazabilidad.md).

### Notificaciones

```mermaid
flowchart LR
  X["recordEvent"] --> E["app_event"]
  E --> R["Reglas del negocio"]
  R --> N["Campana"]
  N --> C["Correo y teléfono<br/>notification_delivery"]
```

### Pagos

El CRM **no cobra con tarjeta** ni se conecta con un procesador de pagos. Registra a mano los
cobros de clientes (Crédito y Balance) y las mensualidades de los negocios (Panel SaaS).

## Vigilancia

**Ajustes → Servicios externos** (quien opera la instancia) reúne:

- base de datos, memoria, tareas detenidas y accesos fallidos;
- incidentes de 7 días, con gravedad, impacto, qué hacer y si ya se resolvieron;
- cada proveedor con su estado, tiempo de respuesta y alternativa;
- las filas de trabajo, con lo atrasado y lo fallido;
- la última señal de cada tarea.

Un servicio que se cae avisa por la campana y el correo de los administradores del negocio
principal. Además: `/api/health` para un vigilante de fuera, Ajustes → Rendimiento para tiempos y
consultas lentas, y Ajustes → Diagnóstico para errores por canal.

## Recuperación

| Qué pasó | Qué hacer | Se pierde algo |
| --- | --- | --- |
| Un proveedor se cae | Nada. Revisa Servicios externos; si dura, sustitúyelo ([cómo](integraciones.md#qué-cambia-solo-y-qué-no)) | No: lo entrante se guarda; un envío fallido queda marcado en el chat |
| Venció una credencial | Vuelve a conectar la cuenta | No |
| Una tarea aparece detenida | Reinicia la app en el hosting | No |
| Una fila crece y no baja | Reinicia. Si sigue, busca la causa en Diagnóstico antes de borrar nada | No |
| La publicación salió mal | [Regresar a la versión anterior](publicar-y-regresar.md#regresar-a-la-versión-anterior) | No |
| La base no responde | Revisa el proveedor de la base. El CRM vuelve solo | Los webhooks se reintentan desde el proveedor durante un tiempo limitado |
| Se perdieron datos | Restaurar un respaldo en otra base y comparar antes de reemplazar | Lo capturado después del respaldo |
| Una conexión dice «no se puede abrir» | Se guardó con otra `ENCRYPTION_KEY`. Vuelve a guardarla | Solo esa credencial |

## Rendimiento

- Consultas con límite de 15 s; cada pantalla pide páginas, no listas completas.
- Lo que tarda va a una fila; la petición contesta antes.
- Una lectura de fondo a un servicio caído falla al momento mientras dura el corte, en vez de
  esperar su tiempo límite. Lo que pide una persona sí se intenta.
- Antes de crear un índice o un caché, mide: Rendimiento → consultas más lentas. Cómo se midió la
  capacidad: [capacidad-maxima.md](capacidad-maxima.md).
