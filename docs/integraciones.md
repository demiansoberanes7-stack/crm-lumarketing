# Integraciones y proveedores externos

Contratos, ficha de cada servicio externo y cómo sustituirlo. El estado en vivo está en Ajustes →
Servicios externos (solo para quien opera la instancia). La lista oficial es
`src/lib/providers/catalog.ts`; una prueba comprueba que coincida con este documento.

## Cómo se conecta el CRM con el exterior

```mermaid
flowchart LR
  M["Módulos del CRM<br/>Bandeja, Agenda, ADS…"] --> K["Contrato por categoría<br/>chatJson, conector de agenda, envío por canal"]
  K --> A["Adaptador del proveedor"]
  A --> F["providerFetch<br/>tiempo límite, medición y corte"]
  F --> X["Servicio externo"]
  F --> H["Salud por proveedor"]
  H --> P["Ajustes: Servicios externos"]
  H -- "se cae o regresa" --> E["Eventos y avisos"]
```

`providerFetch(proveedor, url, init)` se comporta como `fetch` y agrega:

| Regla | Detalle |
| --- | --- |
| Tiempo límite | 30 s si quien llama no pone otro. Meta y Zernio usan 20 s, la IA 60 s |
| Medición | Resultado y tiempo de las últimas 50 llamadas, por proveedor y por proceso |
| Corte (circuit breaker) | Con 5 fallas seguidas de red, tiempo o 5xx, las **lecturas de fondo** se detienen 30 s; luego pasa una de sondeo |
| Envíos | Nunca se cortan ni se repiten aquí. Suponer que va a fallar perdería un mensaje |
| Lo que pide una persona | Siempre se intenta, aunque haya corte: las fallas pueden ser de otro negocio |
| Recuperación | La primera respuesta cierra el corte y el incidente |

Un 4xx no cuenta como caída: el servicio contestó.

### Estados

| Estado | Cuándo |
| --- | --- |
| Sin uso reciente | Nadie lo ha llamado desde que arrancó el proceso |
| Disponible | La última llamada salió bien |
| Degradado | Responde, pero falló 20 % o más de las últimas 20 llamadas, o la mitad tardó más de 10 s |
| Desconectado | 5 fallas seguidas y todavía no vuelve a contestar |
| Credenciales inválidas | HTTP 401 o 403, o código 190 de Meta |
| Límite alcanzado | HTTP 429, o los códigos de límite de Meta |
| Error temporal | 5xx, red o tiempo agotado |
| Error permanente | El dominio no existe, su certificado no sirve o el servicio dice que no lo implementa |
| Proveedor incompatible | Contestó algo que el CRM no puede usar |

## Qué cambia solo y qué no

| Categoría | Contrato | Sustitución |
| --- | --- | --- |
| IA | `chatJson` y `chatTextStream` (`src/lib/ai/index.ts`) | **Automática** si el dueño configuró un respaldo. Repetir una pregunta no duplica nada |
| WhatsApp | `src/server/inbox/send.ts` elige Meta, Zernio o WAHA | **Manual.** Cambiar solo podría duplicar mensajes, perder la ventana de 24 horas o escribir desde otro número |
| Instagram y Messenger | Mismo envío; conexión directa o por Zernio | **Manual**, por la misma razón |
| Citas | `AgendaConnector` (`src/server/agenda/connectors/types.ts`) | **Manual.** La cita se guarda aunque el conector falle |
| Tendencias | Orquestador de `src/server/intel/` | **Automática**: Google Trends, SerpApi y Apify |
| Correo | IMAP y SMTP estándar | **Manual**: cualquier servidor de correo |
| Respaldos | Google Drive | **Manual**: descarga desde Ajustes |

### Cambiar el proveedor de IA

1. Ajustes → Agente IA → Seguridad → IA de respaldo.
2. Elige proveedor, escribe el modelo y su clave. El CRM le hace una pregunta real y solo guarda
   si contesta en el formato que necesita.
3. Queda lista por si falla la principal. «Usar como principal» las intercambia.
4. «Desactivar respaldo» regresa todo a como estaba.

El respaldo actúa cuando la principal rechaza la clave, no tiene saldo, llega a su límite, no
contesta o devuelve algo inservible. En textos que aparecen en vivo solo cambia antes de la
primera letra. El juez del Laboratorio nunca cambia, para que las calificaciones se puedan
comparar. Los cambios quedan en Ajustes → Actividad.

Proveedores admitidos: Groq, OpenRouter, OpenAI y Mistral. La lista es cerrada para que nadie
apunte el servidor a una dirección interna. Quien administra el servidor puede agregar uno propio
con `AI_BACKUP_BASE_URL`.

### Cambiar el proveedor de WhatsApp

Solo una vía está activa por negocio (`whatsapp_settings.provider`). **Guardar una conexión la
vuelve la activa en ese momento**; la anterior deja de recibir y enviar, aunque sus claves sigan
guardadas.

1. A una hora de poco movimiento, conecta la nueva en Ajustes → Conexiones. Se comprueba antes de
   guardar.
2. Registra en el panel del proveedor el webhook que muestra la pantalla.
3. Escribe al número desde otro teléfono y contesta desde la Bandeja.
4. Conserva la conexión anterior unos días. Para regresar, vuelve a guardarla.

Los chats y contactos se conservan: su identidad es `wa_identity`. Las plantillas se aprueban en
cada cuenta de WhatsApp. WAHA no puede escribir a un contacto sin teléfono.

### Cambiar Instagram o Messenger entre Zernio y Meta

En la pantalla del canal, «¿De dónde llegan los mensajes?», y «Probar y guardar». Por Meta directo
no hay notas de voz. Al pasar a Zernio, un chat que venía de Meta se contesta cuando el cliente
vuelve a escribir, porque Zernio usa su propio identificador de conversación.

### Cambiar la base de datos o el hosting

El CRM usa PostgreSQL estándar, sin extensiones ni funciones exclusivas de Supabase.

- **Base:** detén la app, restaura el respaldo en PostgreSQL 17 o mayor, compara conteos, cambia
  `DATABASE_URL` y reinicia.
- **Hosting:** Node 22 o Docker, disco permanente y HTTPS. Copia las variables con la misma
  `ENCRYPTION_KEY` y la carpeta `MEDIA_DIR`, que no viene en el respaldo. Apaga el anterior antes de
  encender el nuevo.
- **Dominio nuevo:** cambia `APP_BASE_URL` y registra otra vez los webhooks y las direcciones de
  Google.

## Webhooks que recibe el CRM

```mermaid
sequenceDiagram
  participant P as Proveedor
  participant R as Ruta del webhook
  participant D as inbound_webhook_event
  participant W as Tarea «Mensajes entrantes»
  P->>R: Evento firmado
  R->>R: Comprueba firma o secreto
  R->>D: Guarda con clave única
  R-->>P: 200
  W->>D: Toma el evento con turno
  W->>W: Procesa una sola vez
  W->>D: Procesado, o reintento con espera
```

- Un evento repetido choca con la clave única y no se procesa otra vez.
- Hasta 8 intentos con espera creciente. Si se agotan queda como fallido durante un año.
- Si la base no está, el CRM contesta 503 y el proveedor vuelve a mandarlo.
- Rutas: `/api/webhooks/*`. El detalle de cada una está en la [referencia](REFERENCIA.md).

## Fichas

En todas: la credencial se guarda cifrada por negocio, salvo que diga «servidor». Las variables
`*_BASE_URL` solo sirven para pruebas. La recuperación es la misma: al volver a contestar, el
estado se corrige solo y lo que estaba en cola se retoma.

### Inteligencia artificial

| | `ai` · IA principal | `ai_backup` · IA de respaldo | `transcription` · Transcripción |
| --- | --- | --- | --- |
| Función | Respuestas y textos | Suplir a la principal | Notas de voz a texto |
| Módulos | Bandeja, Copiloto, Inicio, Laboratorio | Los mismos, menos Laboratorio | Bandeja |
| Interfaz | Formato de OpenAI, `/v1/chat/completions` y `/v1/models` | `/v1/chat/completions` | `/audio/transcriptions` |
| Autenticación | Clave en `Authorization: Bearer` | Igual | Igual; opcional en servidor propio |
| Configuración | Ajustes → Agente IA, `OPENROUTER_*` | Ajustes → Agente IA, `AI_BACKUP_BASE_URL` | `TRANSCRIPTION_*` (servidor) |
| Límites | Los del plan del proveedor; 429 se espera y se reintenta | Igual | 45 s por audio |
| Errores comunes | 401 clave, 402 saldo, 429 límite, 404 modelo | Los mismos | Audio muy largo o formato raro |
| Si no responde | Entra el respaldo; sin él, el turno pasa a una persona | Sigue la principal | El audio se escucha y se puede reintentar |

### Mensajería

| | `meta` | `instagram` | `zernio` | `waha` |
| --- | --- | --- | --- | --- |
| Función | WhatsApp Cloud, Messenger, formularios, públicos, anuncios y publicaciones | Instagram directo | WhatsApp, Instagram, Messenger, TikTok y comentarios | WhatsApp por código QR |
| Interfaz | Graph API `META_GRAPH_API_VERSION` (v25.0) | `graph.instagram.com`, misma versión | `zernio.com/api/v1` | API REST de tu servidor |
| Autenticación | Token permanente o de página | Token de la cuenta | Llave de API | `X-API-Key` |
| Permisos | `whatsapp_business_messaging`, `whatsapp_business_management`, `pages_messaging`; los de anuncios están en [formularios](formularios-meta.md) y [públicos](publicos-meta.md) | Mensajes de Instagram | Los que da su panel | Sesión conectada |
| Webhook | Firma `X-Hub-Signature-256` con `META_APP_SECRET` | Igual | Firma con secreto compartido | Dirección con secreto propio |
| Variables | `META_*` | `CHANNELS` | `WHATSAPP_ZERNIO_ENABLED`, `CHANNELS` | `WAHA_TRUSTED_HOSTS` |
| Límites | Ventana de 24 h, límite por número y por app | Ventana de 24 h | Los de su plan | Los de WhatsApp; no es una vía oficial |
| Errores comunes | 190 token vencido, 131047 ventana cerrada, 4 y 130429 límite | 190, permisos de mensajes | 401 llave | Sesión caída: volver a leer el QR |
| Alternativa | Zernio o WAHA | Zernio | Meta directo o WAHA | Meta o Zernio |

WAHA vive en el servidor de cada negocio: se mide, pero nunca se le aplica el corte.

### Google

| Clave | Función y módulos | Interfaz | Permiso | Errores comunes |
| --- | --- | --- | --- | --- |
| `google_oauth` | Renovar permisos de todo lo de Google | `oauth2.googleapis.com/token` | El de cada servicio | `invalid_grant`: volver a conectar. Cada 7 días si la app está en modo de prueba |
| `google_calendar` | Citas y Meet | Calendar API v3 | Eventos del calendario | 403 permiso, 404 calendario borrado |
| `google_drive` | Respaldos y hoja de control | Drive v3 y Sheets v4 | Archivos creados por el CRM | Espacio lleno |
| `google_ads` | Gasto y ventas reportadas | Google Ads API y Data Manager | Google Ads | Cuenta equivocada o permiso vencido |
| `google_analytics` | Visitas y búsquedas | Analytics Data v1beta y Search Console | Solo lectura | Propiedad equivocada |
| `google_business` | Reseñas y ficha | Business Profile v4 y v1 | `business.manage` | Google debe aprobar el acceso |
| `google_maps` | Leer enlaces cortos de Maps | Redirección pública, solo dominios de Google | Ninguno | Enlace sin coordenadas |

Se configuran en Ajustes → Google. Guía: [google.md](google.md). Las variables de este grupo son
`GOOGLE_BUSINESS` (enciende el módulo) y las `GOOGLE_*_BASE_URL` de pruebas.

### Agenda, portales e investigación

| Clave | Función y módulos | Interfaz | Autenticación | Alternativa |
| --- | --- | --- | --- | --- |
| `zoom` | Enlace de reunión en Citas | Zoom API v2 | App de servidor a servidor | Meet, enlace fijo o sin enlace |
| `mercado_libre` | Preguntas, publicaciones y pedidos | `api.mercadolibre.com` | OAuth con renovación | Ninguna |
| `google_trends` | Tendencias en Inteligencia | Página pública de Trends | Ninguna | SerpApi y Apify |
| `serpapi` | Tendencias | `serpapi.com/search.json` | Clave | Google Trends y Apify |
| `apify` | Tendencias | Apify v2 | Clave | Google Trends y SerpApi |
| `google_suggest` | Búsquedas relacionadas | `suggestqueries.google.com` | Ninguna | Ninguna |
| `youtube` | Videos en Inteligencia | YouTube Data v3 | Clave | Ninguna |
| `denue` | Negocios de la zona | DENUE v1 de INEGI | Clave | Ninguna |

Inteligencia se enciende con `INTEL=on`. Google Trends no es una interfaz oficial: puede limitar o
cambiar sin aviso, por eso tiene sustitutos.

### Avisos y seguridad

| Clave | Función | Interfaz | Autenticación | Si no responde |
| --- | --- | --- | --- | --- |
| `push` | Avisos al teléfono | Web Push del navegador | Llaves propias del CRM | Se reintenta; la campana sí avisa |
| `osv` | Revisar librerías | `api.osv.dev/v1` | Ninguna | Se conserva la última revisión |

### Los que no pasan por `providerFetch`

- **Correo (IMAP y SMTP):** no es HTTP. `src/server/email/mail-host.ts` valida el servidor y pone
  tiempos límite; si falla, se reintenta en la siguiente vuelta.
- **Webhooks de salida y Lumark Connect:** la dirección la escribe el negocio, así que usan
  `outboundRequest`, que rechaza direcciones internas. Reintentos a los 15 s, 1 min y 5 min.
- **Importar una propiedad desde un enlace:** igual, con `outboundRequest`. No salta bloqueos.
- **PostgreSQL:** es parte del núcleo. Sin base, `/api/health` contesta 503.

## Agregar un proveedor

Pasos en [AGENTS.md, sección 6](../AGENTS.md#6-integraciones). No agregues uno que nadie pidió: cada
servicio es otra cuenta, otra clave y otra forma de fallar.
