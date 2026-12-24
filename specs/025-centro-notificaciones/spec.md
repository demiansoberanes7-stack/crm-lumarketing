# 025 — Centro de notificaciones (fases 1 y 2)

**Estado**: en revisión, sin publicar. **Bandera**: `NOTIFICATIONS=on` (apagado por defecto).

## Qué resuelve

El equipo se entera de lo que necesita atención (cliente sin respuesta, contacto
asignado, cotización aceptada, conexión caída) sin revisar cada módulo. Solo dentro
del CRM: el correo (Gmail) es la fase 3 y la monitorización de métricas la fase 4.

## Historias y criterios

1. **Recibir**: la persona responsable ve el aviso en la campana en segundos, con
   prioridad, módulo y enlace al registro. Un evento nunca le avisa dos veces.
2. **Atender**: abrir, marcar leído o no leído, marcar todo, filtrar y buscar.
3. **Decidir reglas**: propietario y administradores crean reglas sin código y leen,
   antes de guardar, qué harían y a quién avisarían.
4. **Silenciar**: cada persona elige prioridad mínima, módulos y horario. Lo crítico
   siempre llega.
5. **Revisar envíos**: historial con estado y reintento manual de lo que falló.

## Límites de privacidad (no negociables)

- Un asesor solo recibe avisos de registros suyos (`advisor-scope.ts`), aunque una
  regla o un grupo lo incluya. Se comprueba al decidir y otra vez al entregar.
- Administrar un negocio **no** da acceso a los avisos de plataforma: son solo del
  dueño de la instancia (`primaryInstance()`).
- Un evento guarda únicamente los datos declarados en `EVENTS[tipo].fields`. Nunca el
  texto de un mensaje, un teléfono o una clave.
- El aviso se borra con su contacto.

## Cómo funciona

```
publishWebhook ─┐
recordDiagnostic ├─► app_event ──► motor (reglas) ──► notification + notification_delivery ──► campana
puntos directos ─┤      ▲
revisión por minuto ────┘
```

- **Registro** (`events.ts`): reutiliza `publishWebhook` y `recordDiagnostic`. Se
  escribe DESPUÉS de guardar el cambio y nunca lo rompe. Consecuencia aceptada: si el
  proceso muere justo entre ambos pasos, ese aviso se pierde; el cambio no. Los eventos
  por tiempo no tienen ese hueco, porque se recalculan desde los datos.
- **Motor** (`engine.ts`): una transacción por evento con `SKIP LOCKED`; cinco intentos
  con espera creciente y después `failed`, visible y reintentable.
- **Entrega** (`dispatcher.ts`): cola por canal con `PENDING → PROCESSING → SENT`,
  `RETRYING`, `FAILED` o `CANCELLED`. Gmail será otro `DeliveryProvider`.
- **Revisión por minuto** (`scans.ts`): cliente sin respuesta, cotización por vencer,
  tarea vencida y cobro atrasado, con turno único en la base. Mira solo los últimos
  tres días tras cumplirse el plazo, para no inundar al encenderlo.

## Reglas

Evento, condiciones con Y/O, plazo o repeticiones en una ventana, prioridad,
destinatarios (responsable, administradores, grupos, personas), horario, espera entre
avisos y máximo diario. Dentro de la espera, la repetición suma al aviso sin leer
(«3 veces»). Si nadie de la lista puede ver el registro, avisa a administración.
A quien hizo el cambio no se le avisa.

## Datos (migración `0166_notifications`)

`app_event`, `alert_rule`, `alert_rule_state`, `notification`, `notification_delivery`,
`notification_preference`, `notification_group`, `notification_group_member`. Solo agrega
tablas. Todas con `organization_id` NOT NULL; `scope` separa lo de la empresa de lo de la
plataforma, que se guarda en el negocio principal. Conservación: eventos y envíos 90 días,
avisos 180.

## API

| Ruta | Quién |
|---|---|
| `GET /api/notifications` · `POST …/read` · `GET/PUT …/preferences` | cada persona, lo suyo |
| `/api/settings/notifications/rules` (+ `/[id]`, `/preview`) | propietario y administradores |
| `/api/settings/notifications/groups` (+ `/[id]`) | propietario y administradores |
| `/api/settings/notifications/history` (+ `/[id]/retry`) | propietario y administradores |

Con la bandera apagada todas responden 404, la tarea no arranca y la cabecera queda igual.

## Regresar atrás

Quitar `NOTIFICATIONS` y reiniciar. Las tablas quedan inertes; no hace falta borrarlas.
