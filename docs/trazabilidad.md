# Del anuncio a la venta

Cómo el CRM sigue un dato desde la campaña que trajo a una persona hasta el
dinero que se cobró y lo que costó el trabajo. Se ve en **Dashboard › Del
anuncio a la venta** y, para una sola persona, en su ficha: **Origen y
recorrido**.

## El recorrido

```mermaid
flowchart LR
  A[Campaña] --> B[Conjunto] --> C[Anuncio]
  C --> D[Llegada<br/>attribution_event]
  D --> E[Contacto]
  E --> F[Conversación]
  E --> G[Oportunidad<br/>lead]
  G --> H[Cotización]
  H -->|aceptada| I[Venta]
  J[Expediente] -->|cerrado| I
  I --> K[Cuenta por cobrar] --> L[Cobro]
  H --> M[Proyecto]
  M --> N[Tareas y horas]
  M --> O[Gastos]
  I -->|conversión| P[Meta]
```

| Paso | Tabla | Se une con |
|---|---|---|
| Campaña, conjunto, anuncio | `campaign`, `ad_set`, `ad_creative` | número de la plataforma (`external_id`), único por negocio |
| Llegada | `attribution_event` | `contact_id`, `campaign_external_id`, `ad_set_external_id`, `ad_external_id`, `form_external_id`, `lead_external_id`, `click_id`, UTM |
| Oportunidad | `lead` | `contact_id` |
| Cotización | `quote` | `contact_id`, `lead_id`; `accepted_at` es la fecha de la venta |
| Negociación | `expediente` | `contact_id`; `closed_at` es la fecha de la venta |
| Cobro | `payment` | `charge_id`, `contact_id`, `expediente_id` o `project_id` |
| Proyecto | `project`, `project_quote` | `contact_id`, `quote_id` |
| Costo | `expense`, `project_time_entry`, `project_budget` | `project_id`, `expediente_id`, `supplier_id` |
| Conversión enviada | `conversion_event` | `conversation_id`, `attribution_id` |

## Qué identificadores llegan

| Fuente | Qué entrega | Qué no |
|---|---|---|
| Formulario de Meta | prospecto, formulario, campaña, conjunto y anuncio | nada si el token no tiene permiso de anuncios |
| Clic a WhatsApp, Messenger o Instagram | anuncio y clic | la campaña: se busca con el número del anuncio en la cuenta publicitaria |
| Formulario de Google Ads | prospecto, formulario, campaña, grupo, anuncio y `gclid` | el nombre de la campaña: sale de la lectura de Google Ads |
| Página de inventario | los cinco UTM, el clic (`gclid`, `gbraid`, `wbraid`, `fbclid`, `ttclid`, `msclkid`) y la página | quien solo pulsa WhatsApp sin llenar la solicitud llega sin campaña |
| Alta a mano | el canal que elija el equipo | cualquier otra cosa |

Lo que la plataforma no entrega se queda vacío. Cada origen lleva su nivel:

- **Confirmada**: llegó el número de la campaña.
- **Parcial**: hay un nombre, un UTM, un anuncio o un clic, pero no ese número.
- **Desconocida**: no llegó nada. No se supone ninguna.

Un nombre escrito en un UTM se une a una campaña conocida solo si hay
exactamente una con ese nombre, o si el UTM trae su número. Sigue siendo parcial.

## Reglas de atribución

| Dato | Regla |
|---|---|
| Primer contacto | la llegada más antigua, tenga o no campaña |
| Último contacto | la más reciente antes de la venta |
| Campaña que lo trajo | la de la primera llegada con campaña |
| Campaña del cierre | la de la última llegada con campaña antes de la venta |

No hay plazo de vencimiento: una compra puede tardar meses. Un anuncio visto
después de comprar no se lleva la venta ni sus cobros. El reporte usa «Campaña
que lo trajo»; se puede cambiar a «Campaña del cierre».

Las reglas viven en `src/lib/attribution.ts` y las cuentas en
`src/lib/trace-report.ts`. El servidor solo trae los registros: el número y la
lista que se abre al tocarlo salen de la misma función.

## Qué cuenta cada número

| Número | Regla |
|---|---|
| Prospectos | contactos creados en el período, sin archivados, sin pruebas del Laboratorio y sin quien solo dejó un comentario o una reseña |
| Venta | cotización aceptada, expediente cerrado o cierre registrado en la ficha, en su fecha. Un cierre que viene de una cotización cuenta una vez. Si solo existe la marca de cierre, venta sin monto |
| Contratado | total de esas ventas en pesos. Un cierre vale lo que se va a cobrar por él, no el precio de la propiedad. Las de otra moneda se cuentan aparte y no se suman |
| Cobrado | pagos en pesos con fecha del período, cada uno una vez. Los de otra moneda se cuentan aparte y no se suman |
| Inversión | lo que reportan Meta Ads y Google Ads. Con dos monedas no se suma |
| Costo por prospecto y por cliente | inversión entre los prospectos o clientes de las campañas que reportan inversión |
| Retorno | cobrado de esas campañas entre su inversión en pesos |
| Costo del proyecto | gastos más horas por su costo. Son las cuentas de la pantalla del proyecto |

Sin dato se lee «Sin datos», nunca cero. La inversión llega por campaña
completa: con un filtro de fuente, cliente, producto, proyecto o vendedor no se
reparte y no se muestra.

**Fuente de verdad.** Google Analytics dice cuántas visitas hubo y de dónde
venían. El CRM dice quién es prospecto, qué compró y cuánto pagó. No se suman.

## Qué pasa al aceptar una cotización

1. Se guarda `accepted_at` y se crean la cuenta por cobrar y el proyecto, como antes.
2. Su oportunidad pasa a la etapa ganada de su proceso y el contacto queda
   marcado como cierre. Cerrar un expediente hace lo mismo.
3. Ese cambio de etapa reporta la compra a Meta si la persona llegó de un
   anuncio y la atribución está encendida ([atribucion-capi.md](atribucion-capi.md)).

Reabrir un expediente quita su venta del reporte. La marca de cierre del
contacto se queda y se quita desde su ficha.

Si el proceso se corta a la mitad, una revisión cada 15 minutos termina las
ventas de la última semana. Una oportunidad que alguien movió después a mano se
respeta.

## Eventos y fallas

`app_event` guarda cada hecho con su origen, su fecha, su resultado y el
historial de errores. Se agregaron `quote.created`, `project.finished`,
`conversion.synced` y `conversion.failed`.

- Un aviso repetido no crea otro contacto ni otra llegada: `dedupe_key` es única por negocio.
- Una conversión que falla por caída o límite se reintenta a los 15 minutos, 1, 4,
  12 y cada 24 horas, hasta los seis días. Un rechazo de Meta no se repite.
- Cada envío lleva `event_id`, para que Meta descarte repetidos.
- `sync_state` guarda la última lectura correcta de cada plataforma. Si una
  falla, conserva esa fecha y el error; lo ya leído no se borra.

## Calidad de los datos

La pestaña **Calidad de datos** revisa todo lo registrado, no solo el período.
Cada revisión dice su regla, su fuente y cuántos registros miró. Solo la abren
propietario y administradores.

**Fichas repetidas.** Se proponen parejas con el mismo teléfono (últimos diez
dígitos) o el mismo correo. El nombre no es una señal. Alguien decide: «Es la
misma persona» une su recorrido de campañas y las cuenta como un solo prospecto,
sin borrar ni mezclar fichas; «Son distintas» deja de proponerlas. Queda en `contact_match` con quién y cuándo.

## Permisos

- Toda consulta lleva el negocio de la sesión.
- Un asesor ve sus contactos y ventas, sin cobros, inversión, proyectos ni calidad.
- Las fichas de otro negocio o de otro asesor responden 404.

| Ruta | Quién |
|---|---|
| `GET /api/trazabilidad` | todos, cada quien lo suyo |
| `GET /api/trazabilidad/registros` | igual; `cobros` pide permiso de finanzas |
| `GET` y `POST /api/trazabilidad/calidad` | propietario y administradores |
| `GET /api/contacts/[id]/trayecto` | quien puede abrir esa ficha |

Filtros: `period` (7d, 30d, 90d, 1y) o `desde` y `hasta`; `fuente`, `campana`,
`asesor`, `cliente`, `producto`, `proyecto` y `modelo` (`adquisicion` o `cierre`).

## Medir la página de inventario

En **Propiedades › Compartir inventario**, el dueño escribe el ID de medición
(`G-…`). La página pregunta a cada visita y no carga nada de Google hasta que
acepta. Mide `view_item`, `clic_whatsapp` y `generate_lead`. No envía nombre,
teléfono ni correo, y la publicidad personalizada va negada.

El Dashboard lee de Analytics visitas, canales, páginas de entrada, campañas,
eventos y ciudades. Si Google no entrega una parte, la pantalla lo dice.

## Activar lo que depende de cuentas

| Para ver | Hace falta |
|---|---|
| Inversión y campañas de Meta | token con `ads_read` en Ajustes › Marketing |
| Formularios de Meta | ese token con `leads_retrieval` y permisos de la página ([formularios-meta.md](formularios-meta.md)) |
| Compras reportadas a Meta | `ATRIBUCION=on` y el conjunto de datos ([atribucion-capi.md](atribucion-capi.md)) |
| Inversión de Google Ads | credenciales de Google Ads con token de renovación |
| Visitas del inventario | ID de medición y la misma propiedad conectada en Google ([google.md](google.md)) |

Las compras todavía no se reportan a Google Ads: subir conversiones fuera de
línea pide un token de desarrollador aprobado y una acción de conversión. El
`gclid` ya se guarda para ese momento.

## Migración y regreso

`drizzle/0196_traceability.sql` solo agrega columnas, índices y la tabla
`contact_match`, y llena fechas y ligas que ya se podían saber. El titular del
anuncio, que estaba guardado como nombre de campaña, pasa a su propio campo. No
borra registros. La versión anterior del CRM funciona con ella aplicada, así que
para regresar basta publicar la versión anterior.
