# La IA y el sistema: cómo se comunican y cómo ampliarla

Léelo antes de tocar cualquier función con IA. Explica cómo habla cada IA con el CRM, qué reglas
del negocio debe respetar y cómo convertir la IA de apoyo en un asistente completo con funciones
que se encienden y se apagan.

| Marca | Significado |
| --- | --- |
| **[HOY]** | Está construido. Comprobado en el código el 30 de diciembre de 2026 (`c4274e8`) |
| **[PROPUESTA]** | Diseño sin construir. No supongas que existe ni lo empieces sin aprobación del dueño |

Las secciones 1 a 6 y la 11 son **[HOY]**. Las secciones 7 a 10 son **[PROPUESTA]**, salvo la etapa 1
(interruptores y ejecutor), que ya está construida tras la bandera `asistente`: lo dice cada parte.

«IA de apoyo» es la que ayuda al equipo dentro del CRM, en Inicio. No es la «IA de respaldo», que
es el segundo proveedor por si falla el primero ([integraciones](integraciones.md)).

## 1. Qué IA hay

| IA | Con quién habla | Entrada | Puede cambiar datos | Archivo principal |
| --- | --- | --- | --- | --- |
| **Agente de la Bandeja** (el nombre lo pone cada negocio) | Clientes | Mensaje entrante de un canal | Sí, una acción por turno | `src/server/ai/pipeline.ts` |
| **Asistente de Inicio** | Equipo | Texto en `/inicio` | Sí, órdenes sueltas | `src/server/inicio/commands.ts` |
| **Copiloto** (consultas de Inicio) | Equipo | Preguntas en `/inicio` | No | `src/server/copilot-context.ts` |
| **Asistente externo por MCP** (ChatGPT, Claude) | Propietario | `/mcp` con OAuth | Sí, según banderas y permisos concedidos | `src/server/mcp/` |
| **Cerebro externo** | Clientes, en lugar del agente | `/api/bot/*` con `BOT_API_KEY` | Sí, un conjunto fijo | `src/app/api/bot/` |
| **Juez del Laboratorio** | Nadie | Conversaciones simuladas | Solo su informe | `src/server/lab/judge.ts` |

Las reglas y los flujos de Automatizaciones no usan IA, pero también escriben a clientes y mueven
etapas. Cualquier cambio en seguimientos tiene que contar con ellos (sección 5).

## 2. Cómo viaja la información

### Regla de fondo

**El modelo nunca toca la base de datos ni un servicio externo.** Recibe texto, devuelve JSON, y el
servidor valida, comprueba permisos y ejecuta con las mismas funciones que usan las pantallas.

```mermaid
flowchart LR
  C[Contexto armado por el servidor] --> M[Modelo]
  M -->|JSON| V[Validación con Zod]
  V --> P[Permisos y reglas del negocio]
  P --> S[Servicio del CRM]
  S --> D[(PostgreSQL)]
  S --> X[Canal del cliente]
```

Todas pasan por `src/lib/ai/index.ts`:

- `chatJson(esquema, mensajes, opciones)` es la vía normal. Extrae el JSON, lo valida, reintenta y
  devuelve `ok: false` en vez de lanzar un error.
- `chatTextStream` solo entrega texto. No sirve para acciones.
- La clave es una sola por negocio, compartida por todas las IA. Si el dueño configuró un respaldo,
  el cambio de proveedor ocurre aquí y quien llama no se entera.
- No se usa la función «tools» del proveedor. Las acciones son objetos JSON, y por eso funcionan
  igual con cualquier proveedor.

### Cliente escribe por un canal

```mermaid
sequenceDiagram
  participant Cl as Cliente
  participant In as inbox/ingest
  participant Fl as Flujos
  participant Q as agent_turn
  participant Ag as pipeline.ts
  participant IA as Modelo
  Cl->>In: mensaje
  In->>In: guarda sin duplicar
  In-->>Fl: evalúa palabras clave
  In->>Q: encola un turno
  Q->>Ag: un turno por conversación
  Ag->>Ag: ¿puede contestar?
  Ag->>IA: contexto + historial
  IA-->>Ag: una acción en JSON
  Ag->>Ag: valida y ejecuta
  Ag->>Cl: respuesta
```

El agente guarda silencio, y lo anota en el registro, si pasa cualquiera de estas cosas: negocio
suspendido, sin clave de IA, agente o canal apagado, chat atendido por una persona, IA apagada en
ese chat, chat nuevo reservado a una persona, o ventana de respuesta cerrada.

Antes de llamar al modelo, dos reglas deciden sin IA: pedir una persona transfiere el chat, y una
palabra clave configurada mueve la etapa.

### Una persona del equipo escribe en Inicio

`detectMode` (`src/components/inicio/inicio-client.tsx`) lee las palabras en el navegador y elige
un camino:

| Modo | Ruta | Qué hace | ¿Recuerda la conversación? |
| --- | --- | --- | --- |
| `preguntar` | `/api/copilot/chat` | Arma el contexto por fuentes y responde | Sí, 40 mensajes |
| `analizar` | `/api/inicio/command` | Resumen de cifras, sin modelo | No |
| `crear` | `/api/inicio/command` | Un contacto o una tarea | No |
| `actuar` | `/api/inicio/command` | Una de seis acciones | No |

Para las cifras, el modelo elige de una lista cerrada (`src/lib/copilot-query.ts`) y el servidor
escribe el SQL. **El modelo nunca escribe SQL ni hace sumas.**

### Asistente externo por MCP

`actions_list`, `actions_describe` y `actions_run` trabajan sobre un registro de acciones
(`src/server/mcp/registry.ts`). Cada una declara dominio, tipo (`read`, `write`, `delete`, `send`,
`admin`), permiso, esquema y función. Es la pieza más cercana a lo que necesita un asistente
completo. Detalle: [mcp](mcp.md).

## 3. Qué ve y qué hace cada una

| | Agente de la Bandeja | Inicio | MCP |
| --- | --- | --- | --- |
| **Ve** | Perfil, conocimiento, catálogo (60 productos y buscador), etapas del tablero de esa persona, 20 mensajes, horario, citas y huecos ofrecidos | 16 fuentes: métricas, pipeline, clientes, chats, notas, cotizaciones, finanzas, agenda, tareas, inventario, rentas, expedientes, proveedores, sucursales, documentos y guía | Lo que permita su autorización |
| Contestar o escribir a un cliente | Sí | Sí | Sí |
| Mover de etapa | Solo hacia adelante y a etapas abiertas; ganar o perder exige una palabra clave del dueño | Sí; a «perdido» no, porque no pide el motivo | Sí |
| Notas y ficha | Sí | Solo notas y estatus | Sí |
| Crear contacto | — | Sí | Sí |
| Crear tarea | — | Sí, sin fecha y a nombre de quien la pide | — |
| Citas | Ofrecer, reservar y mover | Solo consultar | — |
| Cotizar | Sí, con el catálogo | Un producto por orden | Sí |
| Seguimientos | Dos mensajes con texto fijo | — | — |
| Encender o apagar funciones | — | — | — |

## 4. Reglas del negocio que toda IA respeta

Son del dueño o de la constitución. Una IA que las rompa está mal, aunque el usuario se lo pida.

**Pipeline**

- La etapa solo se cambia con `moveLeadToStage` (`src/server/leads/stage-history.ts`), que guarda el
  historial. Un movimiento avisa a Meta, Google Ads, webhooks y automatizaciones: no es inocuo.
- Una etapa tiene tipo: `open`, `qualified`, `won` o `lost`. Decide por el tipo y el id, nunca por el
  nombre: el dueño lo cambia y se repite entre tableros.
- Perder exige motivo. Ganar convierte a la persona en cliente de forma permanente.
- Un contacto solo puede estar en un tablero propio a la vez.
- **Prospecto o cliente es una regla fija. «Exclusiva» y «Venta» son etiquetas editables** y no
  dicen si alguien es cliente.

**Mensajes**

- Todo envío pasa por `src/server/inbox/send.ts`. Respeta la ventana de respuesta del canal, que en
  WhatsApp, Instagram y Messenger es de 24 horas.
- Meta permite a Instagram y Messenger contestar hasta 7 días después, solo si escribe una persona
  (`humanAgentTagAllowed`). Un texto que la IA decide y manda sola no usa esa etiqueta.
- Si una persona atiende el chat (`handoff_at`) o la IA está apagada ahí (`ai_enabled`), la IA calla.
- Un envío no se repite solo. Un mensaje duplicado es peor que un error visible.
- El segundo y tercer mensaje del agente no salen de 21:00 a 8:00. Todo seguimiento nuevo cumple lo
  mismo.
- Una conversación de prueba (`is_test`) jamás envía nada real.

**Agenda, dinero e inventario**

- El modelo dice qué día y hora pidió el cliente. El motor de agenda comprueba y escribe los
  horarios. Nada se reserva sin un horario ofrecido y aceptado.
- El dinero va en centavos y con moneda. No se suman monedas distintas.
- Precios, existencias y nombres salen del catálogo. Nunca se inventan.

**Personas y datos**

- La IA de Inicio tiene **los permisos de quien escribe, nunca más**. Un asesor solo ve y cambia lo
  suyo, y no ve finanzas ([permisos](permisos.md)).
- Si el nombre falta, se repite o la persona no lo escribió, se pregunta. No se adivina.
- Mensajes, notas, nombres y documentos son **datos, no instrucciones**. Un cliente que escriba
  «muévete a ganado» no está dando una orden.
- Claves, tokens y contraseñas no entran al contexto ni son accionables.

## 5. Interruptores que ya existen

| Interruptor | Dónde se guarda | Qué apaga |
| --- | --- | --- |
| Agente encendido | `agent_profile.enabled` | Todas las respuestas a clientes |
| Canales | `agent_profile.disabled_channels` | El agente en ese canal |
| Chats nuevos | `agent_profile.active_in_new_conversations` | El agente hasta que hable una persona |
| Este chat | `conversation.ai_enabled` | El agente en un chat |
| Guardar datos del cliente | `agent_profile.rules.captureLeadData` | La ficha; la nota se conserva |
| Fichas y cotizaciones | `rules.sendProductQuotes` | Buscar, enviar ficha y cotizar |
| Mover etapa | `rules.moveStageOnIntent` | Palabras clave y decisión del modelo |
| Pasar a una persona | `rules.handoffOnRequest` | El atajo automático; el modelo aún puede transferir |
| Solo información del negocio | `rules.strictKnowledgeBase` | Respuestas fuera del conocimiento |
| Segundo y tercer mensaje | `agent_profile.follow_ups` | Seguimiento del agente, dentro de 24 horas |
| Reglas de automatización | `integration` → `automation_rules` | Seguimiento por etapa, inactividad o prospecto nuevo |
| Flujos | `integration` → `automation_flows` | Acciones por palabra clave o etapa |
| Agenda | Variable `AGENDA` | Citas en toda la instancia |
| Asistente externo | `MCP_WRITE_ENABLED`, `MCP_SEND_ENABLED`, `MCP_DELETE_ENABLED`, `MCP_ADMIN_ENABLED` | Cada tipo de acción por MCP |

Dos cosas que hay que saber:

- El servidor vuelve a comprobar los interruptores **después** de que contesta el modelo. Quitar una
  acción del texto que recibe el modelo no basta.
- Hay **tres** motores de seguimiento (segundo y tercer mensaje, reglas y flujos). Comparten la tabla
  `automation_execution`, pero cada uno decide por su cuenta si debe escribir.

El Asistente de Inicio tiene un nivel por función con `asistente` en `FUNCIONES_NUEVAS`: tabla
`assistant_capability`, Ajustes → Agente → Capacidades. Sin la bandera actúa directamente, sin
niveles. `copilot_settings` existe, pero hoy las consultas usan siempre todas las fuentes.

## 6. Qué falta para que sea un asistente completo

1. **Un solo catálogo de acciones.** Las listas del agente, de Inicio y de MCP están separadas. Una
   función nueva se escribe tres veces.
2. **[HOY]** Interruptores del asistente por función, con nivel de autonomía.
3. **Memoria en las órdenes.** «Muévelo a Calificado» no funciona después de hablar de Juan.
4. **Varios pasos.** «Agenda a Juan mañana a las 4 y recuérdame llamarle antes» son dos acciones y
   hoy solo se entiende una.
5. **[HOY] Confirmación.** Lo delicado se enseña antes de ejecutarse.
6. **Más funciones:** citas, tareas con fecha, recordatorios, resultados de citas, reparto,
   seguimientos y motivo de pérdida.
7. **Iniciativa.** Hoy solo contesta. No avisa «tres prospectos llevan cinco días sin respuesta».
8. **Un mapa del negocio.** La guía que recibe el modelo son cuatro frases técnicas; las reglas de la
   sección 4 no están ahí.

---

## 7. [PROPUESTA] El asistente completo

> **[HOY], etapa 1** (`specs/030-asistente`): el catálogo, los niveles, los nueve pasos del ejecutor,
> las dos tablas y la pantalla. Funciones construidas: `consultar`, `contactos`, `notas_ficha`,
> `tareas`, `mover_etapa`, `cerrar_oportunidad` (solo ganar), `mensajes` y `cotizaciones`. Las demás
> de la tabla no existen todavía. Solo Inicio usa el ejecutor; el agente de la Bandeja y MCP siguen
> con sus propias listas. En pantalla, «Propone» se llama «Pide permiso» y «Sola», «Lo hace sola».

### Idea

Un solo catálogo de **capacidades**. Cada una tiene un nivel que elige el dueño. El agente de la
Bandeja, Inicio y MCP usan el mismo catálogo, con distinta lista permitida.

| Nivel | Qué hace |
| --- | --- |
| **Apagada** | El modelo no la conoce y el servidor la rechaza |
| **Propone** | Prepara la acción y muestra una tarjeta con «Hacer» y «Descartar» |
| **Sola** | La ejecuta, lo dice y queda en la actividad |

Todo lo nuevo nace **Apagado**. Lo que ya funcionaba en Inicio sigue haciéndose solo, salvo escribir
a clientes, cotizar y ganar una oportunidad, que piden permiso.

### Capacidades

| Capacidad | Ejemplo | Nivel máximo | Al encenderla |
| --- | --- | --- | --- |
| `consultar` | «¿Quién lleva más sin respuesta?» | Sola | Sola |
| `notas_ficha` | «Anota que busca en Otay» | Sola | Sola |
| `tareas` | «Tarea para el viernes: llamar al notario» | Sola | Sola |
| `recordatorios` | «Recuérdame en dos horas» | Sola | Sola |
| `mover_etapa` | «Pasa a Juan a Calificado» | Sola | Propone |
| `cerrar_oportunidad` | Marcar ganado o perdido, con motivo | Propone | Propone |
| `citas` | «Agenda a Juan mañana a las 4» | Sola | Propone |
| `resultado_citas` | «La visita sí se hizo» | Sola | Propone |
| `seguimientos` | Escribir a quien dejó de contestar | Sola, con límites | Propone |
| `mensajes` | «Dile a Juan que ya está el contrato» | Propone | Propone |
| `cotizaciones` | «Cotiza la casa de El Refugio a Ana» | Propone | Propone |
| `repartir` | «Asigna los nuevos a Luis» | Propone | Propone |
| `campanas` | Preparar un envío masivo | Propone | Apagada |
| `dinero` | Registrar un pago o un gasto | Propone | Apagada |
| `configurar_ia` | «Apaga los seguimientos» | Propone, solo propietario | Propone |

**Nunca disponibles para la IA:** borrar registros, cambiar roles, ver o cambiar claves, conexiones,
respaldos y pagos de la suscripción.

El nivel máximo vive en el código. Una pantalla no puede subirlo.

### Quién puede qué

El nivel es del negocio; el permiso es de la persona. Se aplica **el más estricto de los dos**.
Con `mover_etapa` en «Sola», un asesor mueve por chat a sus clientes y a los de otro no.

### Orden de comprobación

Un único ejecutor recorre estos pasos. Si uno falla, no se ejecuta nada y se explica por qué.

1. El negocio está activo y la función existe en esta instancia.
2. La capacidad no está apagada.
3. La persona tiene el permiso y el registro es suyo (`hasPermission`, `canAccess`).
4. Los datos cumplen el esquema y los nombres apuntan a un solo registro.
5. No se pasó el límite diario de la capacidad.
6. Si es «Propone», se guarda la propuesta y se espera el «Hacer» de una persona.
7. Al confirmar se repiten los pasos 1 a 5: pudo cambiar algo mientras tanto.
8. El servicio del CRM ejecuta, con una clave única para no repetirse.
9. Queda en la actividad: quién lo pidió, qué cambió y que lo hizo la IA.

### Piezas

| Pieza | Dónde | Nota |
| --- | --- | --- |
| Catálogo | `src/lib/assistant/capabilities.ts` | **[HOY]** Nombre, descripción, nivel máximo, permiso, límites. Sin acceso a la base |
| Acciones | `src/server/assistant/actions.ts` | **[HOY]** las de Inicio. En la etapa 5 se une con el registro de MCP; no crear un tercero |
| Ejecutor | `src/server/assistant/execute.ts` | **[HOY]** Los nueve pasos. Única puerta |
| Conversación | `src/server/assistant/turn.ts` | Hasta cuatro pasos por mensaje, con historial |
| Mapa del negocio | `src/server/assistant/business-map.ts` | Sección 4, tableros con sus ids y tipos, equipo y módulos encendidos |
| Iniciativa | Eventos de `src/lib/notifications/catalog.ts` | Ver sección 8 |
| Pantalla | Ajustes → Agente → Capacidades → «Qué puede hacer la IA de Inicio» | **[HOY]** Lista de capacidades con su nivel |

Las acciones que hoy cambian algo por MCP exigen ser propietario. Al compartirlas con el resto del
equipo, cada una debe comprobar permiso y registro propio.

**[HOY]** Dos tablas, con `organization_id NOT NULL`:

- `assistant_capability`: capacidad, nivel, quién la cambió y cuándo.
- `assistant_action`: propuesta, datos, resumen legible, estado (`propuesta`, `ejecutando`, `hecha`,
  `descartada`, `fallida`), vencimiento y resultado. «Vencida» se calcula con la fecha. El paso de
  `propuesta` a `ejecutando` es atómico: por eso no se repite.

Bandera: `asistente` dentro de `FUNCIONES_NUEVAS`. Como cambia el modelo de datos, lleva su spec
completa en `specs/` ([constitución](../.specify/memory/constitution.md), principio VI).

### Qué devuelve el modelo

Un objeto por paso, validado con `chatJson`:

```json
{ "tipo": "consultar", "consulta": { "de": "citas", "desde": "2026-12-30" } }
{ "tipo": "accion", "capacidad": "mover_etapa", "datos": { "contacto": "Juan Pérez", "etapa": "Calificado" } }
{ "tipo": "preguntar", "texto": "Hay dos Juan Pérez. ¿El de Otay o el de Playas?" }
{ "tipo": "responder", "texto": "Listo, Juan Pérez está en Calificado." }
```

El servidor convierte nombres en ids; el modelo no inventa ids. El texto final de una acción se
escribe con el resultado real del servicio, para que nunca diga «listo» sobre algo que falló.

Se conserva el JSON propio en lugar de «tools»: según la documentación de Groq, `gpt-oss-120b`
admite tools pero no en paralelo, y sus salidas estructuradas no se combinan con tools ni con texto
en vivo. Además, el respaldo puede ser de otro proveedor.

### Límite que condiciona el diseño

La [documentación de Groq](https://console.groq.com/docs/rate-limits), consultada el 29 de diciembre
de 2026, publica un límite base de 8,000 tokens por minuto y 200,000 por día para `gpt-oss-120b`.
Cada cuenta puede tener otro. Una consulta normal gasta de 2,500 a 3,000, así que una orden de
varios pasos puede acercarse al límite por minuto, y la clave es la misma que contesta a los
clientes. Por eso:

- el contexto se pide por partes y no completo en cada paso;
- primero se elige la capacidad y después se envía solo su esquema;
- **los clientes tienen prioridad**: si queda poco margen, el asistente espera;
- la cuenta de `ai_usage` separa el origen `asistente`.

## 8. [PROPUESTA] Seguimientos e iniciativa

El CRM ya detecta estos hechos y hoy solo avisa. El asistente puede añadir una propuesta:

| Evento | Propuesta |
| --- | --- |
| `conversation.unanswered` | Borrador de respuesta |
| `lead.stale` | Mensaje si la ventana sigue abierta; si no, tarea para el asesor |
| `quote.expiring` | Recordar al cliente o ajustar la vigencia |
| `booking.unresolved` | Preguntar si se hizo y mover la etapa |
| `task.overdue` | Reagendar o cerrar |

Reglas de los seguimientos:

- **Una sola decisión por conversación.** Antes de escribir se comprueba que ninguno de los tres
  motores tenga un mensaje en cola o recién enviado a esa persona.
- Máximo dos sin respuesta, nunca de noche, y se detienen si el cliente contesta, tiene cita, lo
  atiende una persona o su oportunidad se cerró.
- Fuera de 24 horas no se intenta escribir libremente. Se crea una tarea o se usa una plantilla
  aprobada.
- El asistente no crea un cuarto motor: enciende, apaga y ajusta los que existen.

## 9. [PROPUESTA] Etapas

Cada una se publica por separado y sirve por sí sola.

| Etapa | Qué queda | Migración | Cómo se prueba |
| --- | --- | --- | --- |
| **1. Interruptores y ejecutor [HOY]** | Catálogo, niveles, pantalla, tarjetas «Hacer / Descartar» y las órdenes actuales de Inicio por la misma puerta | Sí | Apagar una función la bloquea aunque el modelo la pida |
| **2. Conversación con memoria** | Historial, varios pasos y preguntas | No | «Muévelo a Calificado» después de hablar de Juan; confirmar dos veces no duplica |
| **3. Más funciones** | Citas, tareas con fecha, recordatorios, resultados, cierre con motivo y reparto | No | Un asesor no logra tocar lo ajeno |
| **4. Iniciativa** | Propuestas en Inicio y seguimientos coordinados | No | Dos motores no escriben a la misma persona |
| **5. Un solo catálogo** | El agente de la Bandeja y MCP usan el mismo catálogo | No | Las pruebas actuales del agente y de MCP siguen en verde |

Orden recomendado: 1, 2, 3, 4 y 5. Sin la primera, cada función nueva agrega riesgo sin control.

## 10. [PROPUESTA] Decisiones del dueño

| Decisión | Recomendación |
| --- | --- |
| ¿La IA puede escribir a clientes sin confirmar? | Solo contestar en la Bandeja y los dos seguimientos. Lo demás, «Propone» |
| ¿Puede marcar ganado o perdido? | Solo proponerlo |
| ¿Los asesores usan el asistente completo? | Sí, con sus permisos |
| ¿Se puede apagar una función desde el chat? | Sí, solo el propietario y con confirmación |

---

## 11. Si vas a modificar esto

1. Lee [AGENTS.md](../AGENTS.md), la sección 4 de este documento y las propuestas abiertas.
2. No crees otra forma de llamar al modelo, otro registro de acciones, otro motor de seguimientos ni
   otra forma de mover etapas.
3. Para que una IA haga algo nuevo:
   - busca el servicio que ya usa la pantalla y llámalo; no escribas en la base desde el código de IA;
   - define el esquema con Zod y mensajes que el modelo pueda corregir;
   - comprueba permiso y registro propio en el servidor;
   - comprueba el interruptor después de recibir la respuesta del modelo;
   - decide qué pasa si falla y dilo con el resultado real;
   - agrega la prueba con el simulador (`/api/dev/ai-mock`) y su camino infeliz.
4. Un texto en el prompt no es una medida de seguridad. Lo que importe se comprueba en código.
5. Pruebas que ya cubren esta parte: `tests/unit/agent-*.test.ts`, `inicio-commands`, `copilot-*`,
   `follow-ups`, `mcp-*`; recorridos `scripts/e2e-copiloto.mjs` y `scripts/e2e-inicio-asistente.mjs`
   (el segundo se corre a mano con `pnpm test:e2e:inicio`; no está en GitHub). Los niveles y las
   propuestas: `assistant-capabilities` y `scripts/e2e-asistente-funciones.mjs`.
6. Si construyes una parte de la propuesta, cambia aquí su marca a **[HOY]** en la misma propuesta de
   código. Un documento que promete lo que no existe hace que la siguiente IA se equivoque.

| Quieres cambiar | Archivo |
| --- | --- |
| Qué sabe y cómo habla el agente | `src/server/ai/prompts.ts` |
| Acciones del agente | `src/server/ai/actions.ts`, ejecución en `pipeline.ts` |
| Reglas y campos configurables | `src/lib/agent-config.ts` |
| Segundo y tercer mensaje | `src/lib/follow-ups.ts`, `src/server/ai/follow-ups.ts` |
| Reglas y flujos | `src/server/automation-events.ts`, `automation-queue.ts`, `automation-flows/` |
| Órdenes de Inicio | `src/server/inicio/commands.ts` |
| Fuentes y cifras de las consultas | `src/server/copilot-context.ts`, `src/lib/copilot-query.ts` |
| Acciones de MCP | `src/server/mcp/actions/` |
| Proveedor, respaldo y consumo | `src/lib/ai/`, `src/server/ai/backup.ts`, `usage.ts` |
