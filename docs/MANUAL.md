# Manual del sistema

Actualizado el 27 de diciembre de 2026 sobre la versión 1.8.0, con lo unido hasta la propuesta 115.

Este es el documento vigente del CRM. Lo acompañan otros dos:

- [Referencia técnica](REFERENCIA.md): cada pantalla, dirección de API, tabla y variable. Se genera del código.
- [Bugs y estado](BUGS.md): qué falló, qué se corrigió y qué sigue abierto.

Si otro documento de `docs/` contradice a este, vale este.

## Contenido

1. [Qué es](#1-qué-es)
2. [Módulos](#2-módulos)
3. [Quién puede hacer qué](#3-quién-puede-hacer-qué)
4. [Arquitectura](#4-arquitectura)
5. [Recorridos principales](#5-recorridos-principales)
6. [Base de datos](#6-base-de-datos)
7. [API](#7-api)
8. [Módulos que se encienden](#8-módulos-que-se-encienden)
9. [Desarrollo y pruebas](#9-desarrollo-y-pruebas)
10. [Publicación, vigilancia y respaldos](#10-publicación-vigilancia-y-respaldos)
11. [Trabajar con ramas en GitHub](#11-trabajar-con-ramas-en-github)
12. [Solución de problemas](#12-solución-de-problemas)
13. [Mapa de documentos](#13-mapa-de-documentos)

## 1. Qué es

Es un CRM para inmobiliarias: reúne los chats de los clientes, el embudo de ventas, el
inventario de propiedades, las citas, los contratos y el dinero. Un agente de IA contesta
mensajes y pasa la plática a una persona cuando hace falta.

Una sola aplicación y una sola base atienden a varios negocios. En el código cada negocio
es una fila de `organization`; en las pantallas también se le llama «instancia».

## 2. Módulos

El orden es el del menú, que se define en `src/config/nav.ts`. El propietario puede ocultar
o renombrar módulos en Ajustes.

### Inicio

| Módulo | Dirección | Qué hace |
| --- | --- | --- |
| Inicio | `/inicio` | Pendientes del día y asistente que entiende frases como «agrega nota a Juan: pidió informes». Si el nombre no existe o está repetido, pregunta antes de cambiar algo. Con `asistente`, escribir a un cliente, cotizar o ganar una oportunidad espera el «Hacer» de quien lo pidió, y el propietario elige en Ajustes → Agente → Capacidades qué puede hacer la IA. Con «Conocimiento», administración carga hasta 10 archivos .md que la IA de consultas usa para contestar a todo el equipo |
| Notificaciones | `/notificaciones` | Avisos del CRM con sus preferencias por persona. Se abre desde la campana. Un asesor solo recibe lo de sus clientes. Guía: [notificaciones.md](notificaciones.md) |
| Dashboard | `/dashboard` | Cifras del negocio con filtro por asesor y gráfica de evolución. «Captación de prospectos» dice por canal, campaña y asesor cuántos entraron, con seguimiento, calificados, con cita y cerrados, y filtra por inmueble y segmento. El asesor ve solo lo suyo. Con `reportes`, administración tiene «Reporte»: comparación con el periodo anterior, costo y ganancia por campaña, descarga para Excel y envío por correo diario, semanal o mensual. «Del anuncio a la venta» sigue cada campaña hasta el cobro, con embudo, vendedores, rentabilidad de proyectos y calidad de datos; cada número abre sus registros. Reglas en [trazabilidad.md](trazabilidad.md). «Inmobiliario» reúne cierres, precio de lista contra cierre, precio por m², propiedades sin movimiento, rentas por vencer, metas del mes y opciones para prospectos. Reglas en [inmobiliario.md](inmobiliario.md) |

### Operación

| Módulo | Dirección | Qué hace |
| --- | --- | --- |
| Bandeja | `/inbox` | Chats de todos los canales, con mensajes en vivo, archivos y notas de voz. Siempre abre en el último mensaje. La lista se carga por páginas al bajar. En el correo se archivan algunos o todos, con «Deshacer»; los archivados se pueden eliminar para siempre del CRM, no del servidor de correo |
| Segmentos | `/segmentos` | Grupos de contactos por reglas: monto, etapa, archivado y otras |
| IA y Automatización | `/automations` | Reglas por palabra clave, seguimientos y flujos. Solo administración |
| Pipeline | `/pipeline` | Embudo en tablero. Cada tipo de contacto (Exclusiva, Venta, Renta) tiene el suyo |
| Agente IA | `/agent` | Personalidad, conocimientos y límites del agente. En «Capacidades» se enciende o apaga la IA por canal. Solo el propietario |
| Prospectos | `/prospectos` | Personas que todavía no compran. Pasan a Clientes con «Convertir a cliente» y pueden regresar |
| Clientes | `/contacts` | Cartera, ficha, notas, consentimientos y datos para contratos. Con `salud`, «Salud de clientes» ordena por quién necesita atención, de 0 a 100 y con su porqué: tiempo de respuesta, actividad, constancia, seguimientos cumplidos e interés, todo con lo que el CRM ya registra. En cada ficha, «Registrar cierre» guarda cada operación con su propiedad, monto, asesor, fecha y lo que se va a cobrar; un cliente puede tener varias. Una cotización aceptada ofrece el mismo botón con sus datos puestos. Es lo que cuentan el Dashboard, el reparto y los reportes |
| Calendario | `/bookings` | Citas. Al tocar un día se ven todas y se pueden borrar. Desde una cita se abre el WhatsApp del cliente. En el celular es una lista de citas por día, sin «Opciones» ni filtros. Al agendar, cada respuesta sube la pregunta que sigue; el ✓ del teclado no se salta día, hora ni duración |

Exclusiva, Venta y Renta son etiquetas con nombre editable. No deciden si alguien es
prospecto o cliente: esa es una regla aparte.

### Comercial

| Módulo | Dirección | Qué hace |
| --- | --- | --- |
| Cotizador | `/quotes` | Cotizaciones con PDF que se envían por chat o correo |
| Inventario | `/catalog` | Propiedades con fotos, ubicación de Google Maps, tipos de crédito, estado y ficha en PDF. Importa y exporta CSV |
| Insumos | `/modulo-insumos` | Valor en existencia, qué falta reabastecer, para cuántas piezas alcanza, tareas de producción e instructivos |
| Limpiar fotos | `/fotos` | Mejora la luz sola y quita lo que se marca con el dedo. Todo corre en el teléfono o la computadora de quien la usa: no se envía ninguna foto, no lleva claves y no cuesta. Los modelos están en `public/modelos` |
| Volantes | `/volantes` | Editor de volantes libres o a partir de una propiedad, con tres diseños a elegir: Clásico, Portada y Lateral. Llevan solos el logo de Datos de empresa; se puede quitar, cambiar por otro o dejar sin logo |
| Sucursales | `/branches` | Existencias por sucursal. La dirección acepta un enlace de Google Maps |
| Crédito y Balance | `/balance` | Cobros, abonos, gastos, deudas del negocio y metas |

### Trabajo

| Módulo | Dirección | Qué hace |
| --- | --- | --- |
| Tareas | `/tareas` | Pendientes sueltos o de un proyecto, agrupados en Atrasadas, Hoy, Después y Terminadas |
| Proyectos | `/projects` | Procesos por pasos, con plantillas por negocio. Con `proyectos`: subtareas, horas, presupuesto, ingresos y egresos por concepto (insumos, viáticos, membresías u otro que se escriba; los mismos del balance general), ganancia, entrega al cliente y encuesta |
| ADS | `/publicaciones` | Publicaciones, reels e historias en la página de Facebook y en Instagram, ahora o programadas; y los resultados de los anuncios de paga. Se enciende con `ads` en `FUNCIONES_NUEVAS` |
| Recordatorios | `/recordatorios` | Avisos de una vez o que se repiten por horas, días, semanas o meses, en la campana y el celular. Suenan como alarma: «En 10 minutos», «Hecho» o «Detener alarma» |
| Hojas de cálculo | `/hojas` | Hojas con fórmulas, plantillas, importación de Excel y CSV y exportación. Hasta 2,000 filas y 78 columnas |
| Expedientes | `/expedientes` | Documentos de cada operación por carpetas. El balance y la utilidad solo los ve administración |
| Contratos | `/contratos` | Se llenan con la ficha del cliente y salen en PDF o Word. Administración puede cargar hasta 10 contratos propios en Word: los datos van como `{{COMPRADOR}}` y las claves nuevas se piden al hacerlo |
| Envíos masivos | `/broadcasts` | Campañas por chat y correo. Solo administración |
| Proveedores | `/suppliers` | Servicios que se revenden, insumos que se compran por unidad (se enlazan con Insumos) y el directorio. Sus categorías se deciden en Ajustes → Mi panel → Proveedores |

### Inteligencia y Ajustes

| Módulo | Dirección | Qué hace |
| --- | --- | --- |
| Laboratorio | `/lab` | Clientes simulados conversan con el agente y un juez lo califica. Nunca envía mensajes reales |
| Inteligencia | `/inteligencia` | Tendencias de mercado |
| Ajustes | `/settings` | Equipo, marca, canales, IA, conexiones, notificaciones, datos de Google, respaldos, diagnóstico y, para quien opera la instancia, seguridad |

En las fichas se toca el texto para corregirlo: se guarda solo al salir del campo, y Escape
lo deja como estaba. En los formularios, el buscador de contactos permite agregar a una persona sin salir. Los
montos se escriben con comas y dos decimales. En el celular los botones de guardar se
ocultan mientras se escribe; «Listo» los devuelve. El menú sale deslizando a la derecha. Los
datos de la persona salen deslizando a la izquierda un chat abierto, o su renglón en la Bandeja,
Prospectos o Clientes; deslizar a la derecha los guarda. Una
notificación se borra deslizándola a la izquierda, y tocar un espacio vacío quita los filtros.

### Catálogo web por asesor

En Inventario → Compartir inventario cada persona tiene su propio enlace. Quien lo abre le escribe
al WhatsApp que esa persona guardó; si no guardó ninguno, al teléfono de la marca (Ajustes, junto al
logo). Ahí mismo se encienden «Publicar mi propiedad» y «Quiero ser asesor»; estas solicitudes llegan a
Ajustes, en Roles y Permisos, y nadie recibe una cuenta hasta que administración la crea. Las visitas, fichas
abiertas, tiempo de lectura y clics salen en el Dashboard, en «Catálogo web», con el filtro por
asesor de siempre. Se guardan sumadas por día, sin datos de quien visita, y no cuentan las del equipo.

En la ficha de una propiedad publicada, «Sitio web» trae solo el enlace de esa propiedad con el número
de su asesor asignado, listo para copiar. Si escribes otra dirección, se usa la tuya; al borrarla vuelve
la automática.

Los enlaces son cortos: `/inventario/nombre-de-la-propiedad` y `/inventario/nombre-del-asesor`. El de una
propiedad abre siempre el WhatsApp de su asesor asignado, aunque alguien lo reenvíe; si cambias de
asesor, el mismo enlace pasa al nuevo. La forma sin `/inventario` y los enlaces largos siguen abriendo.

### Panel SaaS

Está en Ajustes → Panel SaaS y solo lo ve quien opera la instancia, con `saas` en
`FUNCIONES_NUEVAS`. Desde ahí se crean los planes (precio, días de prueba y límites de
usuarios, contactos y propiedades), se da de alta a un negocio, se anotan sus pagos y se
suspende o reactiva.

- Aquí no se cobra: los pagos se anotan a mano. Se puede anular el último.
- Nada se suspende solo. Al vencer, el negocio sale en «Por atender» y llega un aviso.
- Suspender cierra la entrada al equipo del negocio y detiene su IA, sus envíos masivos, sus
  seguimientos, sus flujos automáticos y su reporte por correo. No borra nada: los mensajes que
  lleguen se guardan. Los envíos masivos siguen donde iban al reactivar; los seguimientos que
  tocaban durante la suspensión se cancelan. Anotar un pago también lo reactiva.
- Llegar a un límite frena las altas nuevas del equipo; lo que ya existe sigue igual y los
  prospectos que escriben desde la web o por chat siempre entran.
- El propietario del negocio ve su plan, su uso y sus pagos en Ajustes → Mi negocio → Mi plan.

### Páginas públicas

| Página | Dirección | Qué muestra |
| --- | --- | --- |
| Web de asesor | `/[asesor]`, `/l/[negocio]/[asesor]` y `/c/[enlace]` | Propiedades publicadas de un asesor, con WhatsApp y formulario |
| Inventario del negocio | `/inventario/[negocio]` | Logo y propiedades publicadas, sin datos internos. Apagada por defecto: se enciende en Inventario → «Compartir inventario», donde también se pone el WhatsApp de contacto |
| Pedir un asesor | `/inventario/[negocio]/asesor` | Elegir asesor y contestar unas preguntas; llega a Prospectos ya asignado. Apagada por defecto: se enciende en Ajustes → Equipo y permisos → Reparto de prospectos. Ver [reparto-prospectos](reparto-prospectos.md) |
| Publicar mi propiedad | `/inventario/[negocio]/publicar` | Formulario con hasta 10 fotos para que otras personas propongan una propiedad. Se enciende aparte. Llega como borrador y administración la aprueba o rechaza; los datos de contacto nunca salen en la página |
| Entrega de proyecto | `/entrega/[enlace]` | El cliente acepta o pide cambios y contesta una encuesta. Necesita `proyectos` |
| Avance de proyecto | `/avance/[enlace]` | El cliente ve el estado, el avance y las etapas de su proyecto con sus tareas, y deja notas y dudas. La liga se crea y se desactiva en el proyecto, en «Entregas al cliente»; nunca enseña dinero, horas ni personas del equipo. Necesita `proyectos` |
| Chat web | `/embed/webchat` | Ventana de chat para insertar en otra página |
| Documentos legales | `/legal/terminos`, `/legal/privacidad` y `/legal/tratamiento-de-datos` | Borradores que solo ve quien opera la instancia hasta que se publican con `LEGAL_PAGES` |

## 3. Quién puede hacer qué

Hay tres roles. La tabla completa está en [permisos.md](permisos.md) y la fuente de verdad
es `src/lib/auth/permissions.ts`.

| Rol | Alcance |
| --- | --- |
| Propietario (`owner`) | Todo, incluidas credenciales, IA, webhooks y diagnóstico |
| Administrador (`admin`) | Todo el trabajo del negocio, equipo y marca. No ve credenciales ni diagnóstico |
| Asesor (`member`) | Solo sus clientes, chats, citas, tareas y los contratos de sus clientes. No ve finanzas |

El dueño del negocio más antiguo **opera la instancia**: puede entrar a los demás negocios desde
Ajustes → Roles y Permisos, corregir sus datos y volver con un toque. Cada entrada queda
registrada. Los clientes deben saberlo; está en el borrador de términos.

Al eliminar a alguien su sesión se cierra en segundos. Un administrador puede nombrar a
otro; solo el propietario quita el cargo.

## 4. Arquitectura

Es un monolito de Next.js 15 y React 19: pantallas, API y tareas de fondo viven en un solo
programa. Usa TypeScript estricto, Tailwind CSS, PostgreSQL con Drizzle, Better Auth y Zod.

```mermaid
flowchart LR
  P["Pantallas<br/>src/app y src/components"] --> A["API<br/>src/app/api"]
  C["Canales y sitios web"] --> A
  A --> S["Reglas del negocio<br/>src/server"]
  S --> D[("PostgreSQL")]
  S --> F["Archivos<br/>MEDIA_DIR"]
  T["Tareas de fondo<br/>src/instrumentation.ts"] --> S
  S --> E["Proveedores<br/>mensajería, IA, Google"]
  S -. "avisos en vivo (SSE)" .-> P
```

| Si quieres cambiar | Empieza en |
| --- | --- |
| Una pantalla | `src/components/` y `src/app/(app)/` |
| Menú y nombres de módulos | `src/config/nav.ts` |
| Colores y tema | `src/app/globals.css` |
| Una regla o un cálculo | `src/server/` |
| Qué recibe o devuelve la API | `src/app/api/` |
| Una tabla | `src/lib/db/schema.ts` y `drizzle/` |
| Lo que dice o hace el agente | `src/server/ai/prompts.ts` y `src/server/ai/actions.ts` |
| Un canal | `src/lib/channels.ts` y `src/server/channels/` |
| Un permiso | `src/lib/auth/permissions.ts` y `src/server/auth/advisor-scope.ts` |

Reglas que no se rompen:

- Toda tabla de dominio lleva `organization_id` y toda consulta usa `scoped()`.
- El dinero se guarda en centavos.
- Las credenciales se cifran con `ENCRYPTION_KEY`. **Nunca se cambia esa clave:** lo cifrado
  quedaría ilegible.
- Las conversaciones `is_test` nunca envían mensajes reales.
- Un contacto puede no tener teléfono; su identidad estable es `wa_identity`.
- Las etapas del embudo se cambian con `moveLeadToStage()`, que conserva el historial.
- Las fórmulas de Hojas se calculan en `src/lib/spreadsheet/engine.ts`. El evaluador
  original de jspreadsheet ejecuta texto como código y está anulado a propósito.

## 5. Recorridos principales

### Un mensaje que entra

1. El proveedor avisa a `/api/webhooks/...`.
2. El aviso se guarda en `inbound_webhook_event` antes de procesarse. Se intenta hasta 8
   veces y uno repetido no se guarda dos veces.
3. Se identifica al contacto y se guarda el mensaje.
4. La Bandeja abierta se actualiza sola.
5. Si el agente está activo, espera los mensajes seguidos y contesta una sola vez.

Los avisos que agotan sus intentos quedan como fallidos. El propietario los recupera con
«Reprocesar» en Ajustes → Rendimiento.

### Una nota de voz

1. El audio entra a la Bandeja y se puede escuchar de inmediato.
2. Con `TRANSCRIPTION=on` se convierte en texto, con hasta 4 intentos.
3. El agente contesta por escrito. Si tuvo dudas, pide confirmar.

El equipo también graba y envía notas de voz en WhatsApp, Instagram y Messenger. TikTok no
lo permite. Detalle en [notas-de-voz.md](notas-de-voz.md).

### Una venta

1. El contacto entra al embudo con una oportunidad y avanza por etapas.
2. Se crea una cotización con renglones del inventario.
3. Al aceptarla nacen la orden de servicio, el cobro y el proyecto.
4. Los abonos se registran contra el cobro y alimentan el Balance.

### Una solicitud desde la web

El sitio envía el formulario al CRM, que valida los datos, descarta robots y crea al
prospecto. Si la persona ya existía, agrega una nota y no cambia su ficha. Con el reparto
encendido en Ajustes, le toca a un asesor por turnos o por desempeño.

## 6. Base de datos

PostgreSQL 17 en producción. La lista de tablas está en la [referencia](REFERENCIA.md#tablas) y
cómo se conectan, en el [modelo de datos](modelo-datos.md).

### Crear una migración

`pnpm db:generate` no funciona hoy, así que se escribe a mano:

1. Cambia `src/lib/db/schema.ts`.
2. Crea `drizzle/NNNN_nombre.sql` con el siguiente número libre. Separa las sentencias con
   `--> statement-breakpoint`.
3. Agrega la entrada al final de `drizzle/meta/_journal.json` con un `when` mayor al último.
   Con uno menor, la migración se salta sin avisar.
4. Ejecuta `pnpm db:guard`.
5. Pruébala en una base vacía y en una copia con datos.

El último número y su `when` están al inicio de la [referencia](REFERENCIA.md). No edites una
migración ya aplicada. Antes de tomar un número, revisa los que usan las propuestas abiertas.

La base de producción tiene todo lo que crean estas migraciones, y además tablas y columnas de
una versión anterior que el código no usa. Revisa la tabla real antes de alterarla.

## 7. API

Cada petición pasa por identidad, permiso, validación con Zod y regla del negocio. Todas las
direcciones, sus métodos y quién entra están en la [referencia](REFERENCIA.md#api).

| Puerta | Quién la usa | Cómo se identifica |
| --- | --- | --- |
| `/api/...` | Las pantallas | Sesión iniciada |
| `/api/webhooks/...` | Proveedores de mensajería | Dirección secreta y firma |
| `/api/connect/v1/...` | WordPress y otros sistemas | Llave de API del negocio |
| `/api/lumark-connect/v1/...` | La web de propiedades | Dirección registrada, y clave para el panel |
| `/api/bot/...` | Un robot externo | `BOT_API_KEY` |
| `/mcp` | Asistentes de IA | OAuth con permiso en pantalla, o token personal de «Mi cuenta». Ver [README-MCP](../README-MCP.md) |

| Código | Significa | Qué hacer |
| --- | --- | --- |
| 401 | No hay sesión o la clave no sirve | Entrar o revisar la clave |
| 403 | El rol no tiene permiso | Revisar [permisos.md](permisos.md) |
| 404 | No existe, es de otro asesor o el módulo está apagado | Revisar la dirección y las banderas |
| 409 | Choca con datos existentes | Actualizar y elegir otro valor |
| 422 | Un dato no es válido | El mensaje dice cuál |
| 429 | Demasiados intentos | Esperar unos minutos |
| 500 | Error no previsto | Buscar `x-correlation-id` en el registro |
| 503 | La base no responde o la consulta pasó de 15 segundos | Revisar la base |

## 8. Módulos que se encienden

Son variables del servidor y valen para todos los negocios. Los seis primeros
responden 404 si están apagados. Hay que reiniciar para que un cambio surta efecto.

| Variable | Qué enciende |
| --- | --- |
| `CHANNELS` | Canales además de WhatsApp: `instagram`, `messenger`, `tiktok` y otros |
| `AGENDA` | Calendario y citas |
| `INTEL` | Inteligencia de mercado |
| `ATRIBUCION` | Origen de anuncios y reporte a Meta |
| `GOOGLE_BUSINESS` | Reseñas de Google |
| `GLOBAL_CHANNEL` | Monitoreo y Conexión Web |
| `TRANSCRIPTION` | Notas de voz a texto |
| `MCP_ENABLED` | Asistentes de IA externos. Está encendido salvo que valga `false` |
| `NOTIFICATIONS` | Centro de notificaciones. Viene encendido; `off` lo apaga |
| `DEVICE_CACHE` | Copia en el navegador para seguir viendo el CRM durante una caída. Guía: [copia-en-el-dispositivo.md](copia-en-el-dispositivo.md) |
| `LEGAL_PAGES` | Publica los documentos legales, si ya no tienen nada entre corchetes |
| `FUNCIONES_NUEVAS` | `todas`, o una lista: `auditoria` (actividad y sesiones), `proyectos` (subtareas, horas, presupuesto, entregas y encuesta), `copiloto` (cifras exactas), `salud` (calificación de clientes), `push` (avisos en el celular), `reportes` (reporte por correo y Excel), `fotos` (limpiar fotos en el propio aparato), `saas` (planes, límites, pagos y suspensión de los negocios de la instancia), `ads` (publicar y programar en Facebook e Instagram), `asistente` (niveles por función de la IA de Inicio y permiso antes de lo delicado), `efectos` (microinteracciones; ver [efectos.md](efectos.md)) |
| `KEEP_AWAKE` | El servidor se visita a sí mismo para no dormirse |

## 9. Desarrollo y pruebas

1. Instala Node.js 22 y PostgreSQL 16 o superior, y ejecuta `corepack enable`.
2. `pnpm install --frozen-lockfile`.
3. Copia `.env.example` como `.env` y genera claves nuevas. No uses las de producción.
4. `pnpm dev`. Las migraciones se aplican al arrancar.
5. Crea la primera cuenta en `/register`.

| Comando | Qué comprueba |
| --- | --- |
| `pnpm db:guard` | Que las migraciones y su registro coincidan |
| `pnpm typecheck` y `pnpm lint` | Tipos y estilo |
| `pnpm test` | Pruebas unitarias |
| `pnpm build` | Que compile para producción |
| `pnpm test:e2e:<módulo>` | Un recorrido completo, con la app encendida y servicios simulados |
| `pnpm deps:lista` | Actualiza la lista de librerías del panel de Seguridad. Se corre al cambiar `pnpm-lock.yaml` |
| `pnpm docs:referencia` | Vuelve a generar la referencia técnica |

Consejos para los recorridos:

- Usa una base nueva para comparar; los guiones se contaminan entre sí.
- `next dev` puede reiniciarse por memoria. Ayuda `NODE_OPTIONS=--max-old-space-size=6000`.
- Con `next start` los servicios simulados responden 404.
- `next dev --turbopack` da fallos falsos en los recorridos de PDF, volantes y móvil.

## 10. Publicación, vigilancia y respaldos

Unir a `main` publica en producción y aplica las migraciones. Tarda unos 6 minutos. El paso a
paso, cómo comprobarlo y cómo regresar están en
[publicar-y-regresar.md](publicar-y-regresar.md).

- **Salud:** `/api/health` dice si la base responde y si alguna tarea interna se detuvo.
- **Servicios externos:** Ajustes → Servicios externos enseña cada proveedor, las filas de trabajo y
  los incidentes. Solo para quien opera la instancia. Guía: [infraestructura.md](infraestructura.md).
- **Vigilante:** revisa el CRM cada 30 minutos desde GitHub. Se enciende con la variable
  `HEALTH_URL` de Actions.
- **Respaldos:** copia diaria y cifrada en Google Drive. Se conecta en Ajustes → Rendimiento →
  Respaldos externos. Guía: [respaldos.md](respaldos.md).
- **Fotos y archivos:** viven en `MEDIA_DIR`, fuera de la base, igual que los contratos en Word,
  los .md de la IA y el historial de seguridad. El respaldo no los incluye: guarda una copia
  de los originales.
- **Seguridad:** Ajustes → Seguridad compara las librerías con la base abierta osv.dev y dice
  cómo resolver cada aviso. CodeQL revisa el código en GitHub; sus resultados están en la
  pestaña Security. Los fallos abiertos no se describen en propuestas ni comentarios, porque
  el repositorio es público.

## 11. Trabajar con ramas en GitHub

`main` es lo que está publicado. Una **rama** es una copia para trabajar sin tocarlo, y una
**propuesta** (pull request) pide pasar esa copia a `main`. Nunca se edita `main` directamente.

### Desde la página de GitHub

1. **Crear la rama.** En el repositorio, abre el menú que dice `main`, escribe el nombre y pulsa
   «Create branch». Usa un nombre que diga el trabajo: `arreglo/telefono-clientes`,
   `mejora/insumos`.
2. **Hacer el cambio.** Con tu rama elegida en ese menú, abre el archivo, pulsa el lápiz, edita y
   guarda con «Commit changes…» en esa misma rama. Escribe qué cambió y por qué.
3. **Abrir la propuesta.** «Pull requests» → «New pull request»: `base: main` y `compare:` tu
   rama. Explica qué cambia y cómo se probó. Si falta trabajo, elige «Create draft pull request».
4. **Esperar las tres revisiones.** Salen al final de la propuesta y tardan cerca de 25 minutos.
   En rojo no se une: abre «Details» para ver cuál falló.
5. **Unir.** Pulsa la flecha del botón verde, elige **«Create a merge commit»** y confirma. No
   uses «Squash» ni «Rebase». **Esto publica en producción** en unos 6 minutos.
6. **Comprobar.** Abre `/api/health` y la pantalla que cambió. Después borra la rama con
   «Delete branch»; el cambio ya está en `main`.

### Actualizar una rama que se quedó atrás

Si otra propuesta se unió antes, la tuya dice «This branch is out-of-date». Pulsa
**«Update branch»** con la opción «Update with merge commit» y espera otra vez las revisiones.

Si dice «This branch has conflicts», las dos cambiaron las mismas líneas. «Resolve conflicts»
las muestra: deja el texto correcto y borra las marcas `<<<<<<<`, `=======` y `>>>>>>>`. Si no
sabes cuál va, no adivines: pide ayuda en la propuesta.

### Desde una computadora

```bash
git switch main && git pull                # partir de lo publicado
git switch -c mejora/insumos               # rama nueva
# …cambios…
pnpm typecheck && pnpm lint && pnpm test   # revisar antes de subir
git add archivo1 archivo2                  # solo lo que toca
git commit -m "fix(insumos): qué cambió y por qué"
git push -u origin mejora/insumos          # después se abre la propuesta en GitHub

# Ponerla al día con main
git fetch origin && git merge origin/main && git push
```

### Con Claude

Pídele una sola cosa por rama y di qué esperas ver: «En una rama nueva, corrige el teléfono en
Clientes, pruébalo en pantalla de iPhone y abre la propuesta. No la unas». Únela tú, o autorízalo
con claridad: «une la 95». Si trae una migración, debe avisarte antes.

### Deshacer algo publicado

Abre la propuesta que lo causó y pulsa **Revert**: crea otra propuesta que lo deshace. Espera las
revisiones y únela. Si traía una migración, lee antes
[publicar-y-regresar.md](publicar-y-regresar.md).

### Reglas

- Una rama por trabajo y una propuesta por rama.
- Nada de claves, correos, teléfonos ni datos de clientes en código, mensajes o capturas.
- No se reescribe la historia de una rama ajena (`push --force`, `rebase`).
- No se quita una prueba para que salga verde.
- Las claves se ponen en el panel de Hostinger, una por una.

## 12. Solución de problemas

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| El sitio no abre después de publicar | Una migración o variable falló | Revisar el registro y regresar a la versión anterior |
| La primera visita tarda | El hosting durmió la app | `KEEP_AWAKE=on`, si el plan lo permite |
| Un servicio externo aparece desconectado | Falló cinco veces seguidas | Ajustes → Servicios externos dice qué afecta y qué hacer. Se corrige solo al volver |
| La IA deja de contestar por límite o saldo | El proveedor de IA | Configurar la IA de respaldo en Ajustes → Agente IA |
| No entran mensajes | El permiso del canal venció o cambió la dirección del aviso | Reconectar el canal en Ajustes |
| Entran, pero el agente no contesta | Agente apagado, chat tomado por una persona o clave de IA inválida | Revisar en ese orden |
| No se puede enviar: error 131047 | Pasaron 24 horas desde el último mensaje del cliente | Esperar a que escriba o usar una plantilla |
| Una nota de voz dice «No se pudo transcribir» | Falló el proveedor o la descarga | «Reintentar»; el audio se puede escuchar |
| Falta un canal o módulo | Su variable está apagada | Sección 8 |
| «La consulta tardó demasiado» | Pasó de 15 segundos | Reducir el rango y avisar si se repite |
| Las automatizaciones no se pueden leer | Se guardaron con otra `ENCRYPTION_KEY` | Volver a guardarlas |
| Google se desconecta cada 7 días | La app de Google está en modo de prueba | Pasarla a producción en Google Cloud |
| `EMAXCONNSESSION` | Demasiadas conexiones a la base | Cerrar copias locales conectadas. No subir el límite sin medir |
| Olvidé mi contraseña | — | Ajustes → Equipo, o `/recuperar` si hay `AUTH_SMTP_*` |

## 13. Mapa de documentos

| Documento | Para qué | Estado |
| --- | --- | --- |
| [MANUAL](MANUAL.md), [REFERENCIA](REFERENCIA.md), [BUGS](BUGS.md) | Sistema completo | Vigentes |
| [AGENTS.md](../AGENTS.md) | Reglas oficiales para agentes y personas que modifican el código | Vigente |
| [CLAUDE.md](../CLAUDE.md) | Mapa detallado del código | Vigente |
| [integraciones](integraciones.md) | Cada proveedor externo, sus contratos y cómo sustituirlo | Vigente |
| [ia-y-sistema](ia-y-sistema.md) | Cómo se comunica cada IA con el CRM y diseño del asistente completo | Vigente; las secciones 7 a 10 son propuesta |
| [infraestructura](infraestructura.md) | Tareas de fondo, flujos, vigilancia y recuperación | Vigente |
| [permisos](permisos.md) | Roles | Vigente |
| [efectos](efectos.md) | Microinteracciones: qué hace cada una y dónde está | Vigente |
| [publicar-y-regresar](publicar-y-regresar.md) | Publicar y volver atrás | Vigente |
| [respaldos](respaldos.md) | Copias y recuperación | Vigente |
| [copia-en-el-dispositivo](copia-en-el-dispositivo.md) | Uso durante una caída | Vigente |
| [plan-acceso-google](plan-acceso-google.md) | Entrar con Google y aprobar accesos | Plan, sin construir |
| [notificaciones](notificaciones.md) | Eventos, reglas y avisos en el celular | Vigente |
| [reparto-prospectos](reparto-prospectos.md) | A quién le toca cada prospecto, perfil del asesor y botón de atención | Vigente |
| [google](google.md) | Analytics, Search Console y Calendar: conexión y errores | Vigente |
| [capacidad-maxima](capacidad-maxima.md) | Cuántos negocios y personas aguanta, y cuándo crecer | Medición del 25 de diciembre |
| [diagnostico-evolucion](diagnostico-evolucion.md) | Revisión previa a las funciones nuevas | Diagnóstico |
| [notas-de-voz](notas-de-voz.md) | Audios y transcripción | Vigente |
| [README-MCP](../README-MCP.md), [mcp](mcp.md) y [mcp-setup](mcp-setup.md) | Asistentes de IA | Vigentes |
| [agenda-conectores](agenda-conectores.md), [atribucion-capi](atribucion-capi.md), [mercado-libre](mercado-libre.md), [copiloto-agente](copiloto-agente.md) | Módulos opcionales | Guías por módulo |
| [ADR 001](adr-001-canales-opcionales.md), [002](adr-002-conectores-de-agenda.md), [003](adr-003-canal-web-multi-instancia.md) | Decisiones de arquitectura | Vigentes |
| [capacitacion-arveo-crm](capacitacion-arveo-crm/README.md) | Curso y manual de usuario con capturas | Vigente |
| [GUIA-VINCULACION](GUIA-VINCULACION-WEB-PORTAFOLIO-PROPIEDADES.md) | Publicar el catálogo de un asesor: link, página e iframe | Vigente |
| [optimizacion](optimizacion/) | Archivos, memoria y latencia: qué se midió y cómo se opera | Vigente |
| [deuda-tecnica](deuda-tecnica.md) | Historial de auditorías hasta diciembre | Histórico; mezcla resueltos y abiertos |
| [modelo-datos](modelo-datos.md) | Cómo se conectan las tablas del ciclo comercial y sus límites | Vigente |
| [DOCUMENTACION-COMPLETA-SISTEMA](DOCUMENTACION-COMPLETA-SISTEMA.md), [SISTEMA-COMPLETO](SISTEMA-COMPLETO.md) | Descripciones de octubre | Históricos |
