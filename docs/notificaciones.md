# Notificaciones

Un solo motor para todo el CRM. Los módulos no envían nada por su cuenta: dejan un evento y el
motor decide a quién, cuándo y por dónde.

## Cómo funciona

1. **Evento.** Llega por `publishWebhook`, por `recordEvent` o de la revisión de cada minuto
   (`src/server/notifications/scans.ts`), que detecta lo que depende del tiempo.
   Lo que nace con plazo 0 avisa al momento: quien lo guarda llama a `notifySoon` y se revisa solo
   ese evento. Hoy lo hacen mensaje, correo, comentario, reseña, contrato, encuesta y
   persona nueva; los demás esperan a la revisión de cada minuto, que también recoge lo que se pierda.
   Si a la IA le toca contestar un mensaje, tiene 30 segundos antes de que se avise a una persona.
2. **Regla.** Cada negocio tiene las suyas en Ajustes → Notificaciones: evento, condiciones,
   prioridad, destinatarios, canales, horario y espera entre avisos iguales.
3. **Destinatarios.** Un asesor solo recibe lo de sus clientes. Se vuelve a comprobar al entregar.
4. **Preferencias.** Cada persona elige prioridad mínima, módulos, eventos, horario y zona horaria.
5. **Cola.** Tabla `notification_delivery`, un renglón por canal, con hasta cinco intentos cada vez más espaciados.
   La campana, el celular y el correo se entregan por separado: uno lento no detiene a los otros.
6. **Canales.** `crm` (campana), `email` (lista del negocio) y `push` (celular y computadora). Para
   agregar otro basta un proveedor en `dispatcher.ts`.

Si algo de esto falla, la operación que lo causó no se entera: registrar un evento nunca lanza error.

## Eventos

La lista completa es `EVENTS` en `src/lib/notifications/catalog.ts`; las pantallas se arman con ella.

| Módulo | Eventos |
| --- | --- |
| Prospectos y clientes | contacto asignado, prospecto nuevo, cliente nuevo, cumpleaños, cambios de prioridad, monto y etapa, ganado, perdido, sin seguimiento, cliente en riesgo |
| Bandeja | mensaje nuevo, sin respuesta, la IA se apagó (seguimiento humano), mensaje sin enviar, correo nuevo, comentario nuevo, reseña de Google |
| Inventario | propiedad por aprobar, producto agotado en una sucursal |
| Insumos | por terminarse (llegó a su mínimo), agotado, elaboración registrada |
| Cotizaciones y contratos | contrato guardado; cotización enviada, aceptada, rechazada, por vencer, vencida |
| Proyectos y tareas | proyecto nuevo, cambio de etapa, entrega próxima, atrasado, encuesta contestada; tarea asignada, terminada, por vencer, vencida |
| Crédito y Balance | pago, gasto, cobro por vencer y atrasado, pago de deuda próximo, renta por terminar |
| Recordatorios | recordatorio (ver abajo) |
| Calendario | cita nueva, modificada, próxima |
| Envíos masivos | terminado, con errores |
| Equipo | persona nueva, alguien entró al CRM |
| IA, conexiones y sistema | automatización o IA con fallos, conexión caída, webhooks, errores internos, tarea detenida, respaldo fallido; con el panel SaaS, negocio por vencer y vencido |

«Cliente en riesgo» necesita la función `salud`. Un insumo solo avisa si tiene existencia y mínimo capturados.

Nacen apagados, porque pueden sonar mucho: elaboración, correo nuevo, comentario nuevo, contrato guardado, tarea terminada,
alguien entró al CRM, prospecto perdido y cotización enviada. Se encienden en Ajustes → Notificaciones → Reglas.

## Seguimiento humano

«Seguimiento humano a {nombre}» sale cada vez que la IA deja de contestar una conversación: el cliente pidió una persona,
la IA no pudo, alguien movió el interruptor (en la bandeja o por MCP) o el dueño respondió desde su teléfono. Va al
responsable de la conversación, o a los administradores si no tiene, e incluye a quien la apagó. No espera entre avisos.
Si ya estaba apagada no se repite, y no sale en chats de prueba, comentarios ni reseñas de Google.

## Recordatorios

Módulo `/recordatorios` (`src/lib/reminders.ts`, `src/server/reminders/`, tabla `reminder`). No tiene avisos propios: cada
10 segundos `fireDueReminders` convierte lo que ya toca en eventos `reminder.due`.

- El plan se guarda en la hora del negocio y cada vez se cuenta desde la primera: el 31 cae el último día de los
  meses cortos y vuelve al 31. Cambiar la zona horaria recalcula los próximos.
- Avanzar la fecha y dejar el evento van en la misma transacción, con un turno en la base: dos procesos no repiten.
- Tras una caída solo cuenta la última vez de cada uno. Con más de tres atrasados, la persona recibe un solo aviso con el total.
- En horario de silencio, el aviso nuevo de un recordatorio sustituye al que no había salido.
- Nace con campana y celular. El correo es una lista del negocio, así que se enciende a propósito en Reglas → Recordatorio.
- Suena como alarma (`src/lib/reminder-alarm.ts`). Con el CRM abierto, `ReminderAlarm` toca un timbre hasta 5 minutos. Con
  el CRM cerrado, `ringAgain` manda el mismo aviso al celular cada 3 minutos, 5 veces en total. Leerlo, posponerlo 10
  minutos o marcarlo hecho lo calla en todos los aparatos.
- Límites del navegador: el sonido del aviso con el CRM cerrado lo pone el teléfono y respeta Silencio y No molestar; y
  la página no suena hasta que alguien la toca una vez.
- Un asesor solo ve y crea los suyos; administración puede ver los del equipo y crearlos para otra persona.

## Celular y computadora

Se enciende con `push` en `FUNCIONES_NUEVAS`. No hay claves que configurar: la pareja VAPID se crea
la primera vez y la privada se guarda cifrada con `ENCRYPTION_KEY` en `push_key`. Si esa clave
cambiara, todos tendrían que volver a activar sus avisos.

- **Activar:** Notificaciones → Mis dispositivos, o Ajustes → Notificaciones → Dispositivos → «Activar notificaciones». Ahí mismo salen los pasos para iPhone, Android y computadora. El permiso solo se pide al tocar el botón.
- **iPhone y iPad:** desde iOS 16.4 y solo con el CRM en la pantalla de inicio: en Safari, Compartir →
  «Agregar a inicio», y abrirlo desde ese icono.
- **Android y computadora:** Chrome, Edge o Firefox. Instalarlo es opcional.
- **Qué se lee en la pantalla:** qué pasó y cuántos avisos hay. Nunca nombres, montos ni mensajes.
- **Se da de baja** al cerrar sesión, al cambiar la contraseña, desde la lista propia o por administración.
  Si Apple o Google dicen que el aparato ya no existe, queda vencido solo.
- `public/sw.js` es el mismo proceso de la copia en el dispositivo. Con la copia apagada se registra
  como `/sw.js?solo-avisos` y no toca ninguna petición.

El servidor solo llama a los servicios de Apple, Google, Mozilla y Microsoft. `PUSH_TRUSTED_HOSTS`
existe para las pruebas locales; en producción va vacío.

## Administración

En Ajustes → Notificaciones: reglas, correos, dispositivos del equipo con sus cifras, grupos e
historial con reintento. «Aceptado» quiere decir que Apple, Google o el servidor de correo lo
recibió. Que haya sonado o se haya visto no se puede saber.

Se conservan 90 días de envíos y 180 de avisos.

## Correos que caen en no deseados

Sale un correo por persona, dirigido a ella. Además ayuda: SPF, DKIM y DMARC en el dominio, no usar
esa cuenta para envíos masivos (los rebotes dañan su reputación) y, en Gmail, un filtro para el
remitente con «Nunca enviar a spam».

## Regresar

Quitar `push` de `FUNCIONES_NUEVAS` apaga el canal; lo pendiente se cancela y la campana y el correo
siguen. `NOTIFICATIONS=off` apaga todo el centro. Las migraciones solo agregan: volver a una versión
anterior no necesita tocar la base.

## Sin construir

- Correo personal por usuario: hoy es una lista del negocio.
- Plantillas de texto editables, y límites de reintento y conservación desde la pantalla.
- Consumo de la IA, cambios de permisos y límites de un plan.
- Prueba en un iPhone y un Android reales. Lo automático simula el servicio de Apple y Google.

## Citas y tareas vencidas

Quince minutos después de la hora fijada, una cita o una tarea que sigue abierta avisa a su responsable y, al entrar al CRM, sale una ventana que pregunta en qué terminó.

| Qué | Cuándo cuenta | Aviso |
|---|---|---|
| Cita | 15 minutos después de su hora de inicio | Regla «¿Se hizo la cita?» |
| Tarea con horario | 15 minutos después de su hora de fin | Regla «¿Se hizo la tarea?» |
| Tarea con día y sin hora | Al terminar ese día, en la hora del negocio | Regla «Tarea vencida», a las 8 de la mañana siguiente |

| Respuesta | Cita | Tarea |
|---|---|---|
| Sí se hizo | `realizada` | `terminado` y archivada |
| Se reagenda | Sigue `agendada` con su nueva fecha | Sigue abierta con su nueva fecha |
| Dar por concluida | `concluida` | Archivada con `outcome = concluida` |
| No se realizó | `no_show` | Archivada con `outcome = no_realizada` |

- La ventana pregunta a la persona responsable. Lo que no tiene a nadie del equipo a cargo le toca a administración.
- «Dejar para después» la calla en esa pestaña. Vuelve al abrir el CRM de nuevo o al tocar el aviso.
- Al estrenar la regla no se avisa de lo que ya estaba vencido; eso solo sale en la ventana.
- Las citas con resultado salen del calendario y quedan en «Citas archivadas», abajo del mismo. Desde ahí se pueden volver a abrir.
- El Dashboard las cuenta en «Seguimiento de citas y tareas». Lo reagendado cuenta en el período en que se movió.
- Los recordatorios no entran aquí: tienen su propio «Hecho».

Prueba: `pnpm test:e2e:seguimiento`.
