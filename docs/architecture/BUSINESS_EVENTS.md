# Eventos empresariales tipados

Catálogo central de eventos de negocio con sobre común y payload validado. Vive en
`src/lib/events/business/` y es independiente del bus SSE de `src/server/events/bus.ts`
(ese sigue siendo solo para refrescar pantallas).

## Sobre

Todo evento incluye:

| Campo | Descripción |
| --- | --- |
| `eventId` | Identificador único (`evt_<uuid>`). |
| `type` | Tipo registrado en el catálogo. |
| `version` | Versión del contrato del payload; hoy `1` para todos. |
| `organizationId` | Empresa propietaria del evento. |
| `occurredAt` | ISO 8601 con zona horaria. |
| `source` | `user`, `agent`, `system`, `webhook` o `integration`. |
| `correlationId` | ID de correlación; `null` cuando no hay uno. |
| `payload` | Datos validados por el esquema Zod de ese tipo y versión. |

## Catálogo v1

| Tipo | Payload |
| --- | --- |
| `contact.created` | `contactId`, `name`, `phone?`, `source?`, `actorUserId?` |
| `contact.updated` | `contactId`, `changedFields[]`, `actorUserId?` |
| `message.received` | `messageId`, `conversationId`, `channel`, `contactId?`, `text?`, `threadRef?` |
| `lead.created` | `leadId`, `contactId`, `stageId`, `pipeline`, `source`, `actorUserId?` |
| `lead.stage.changed` | `leadId`, `contactId`, `fromStageId`, `toStageId`, `source`, `actorUserId?`, `lossReason?` |

## Publicar

Siempre **después** del commit de la operación de negocio. El publicador valida el
payload contra el esquema de ese tipo/versión y lanza `BusinessEventValidationError`
si no coincide.

```ts
import { publishBusinessEvent } from "@/lib/events/business";

publishBusinessEvent({
  type: "lead.stage.changed",
  organizationId: ctx.organizationId,
  source: "user",
  correlationId: corr,
  payload: {
    leadId,
    contactId,
    fromStageId: previous?.id ?? null,
    toStageId: next.id,
    source: "dueno",
    actorUserId: ctx.userId,
  },
});
```

## Consumir

El bus es in-process y por organización; no persiste eventos ni los reenvía a otros
procesos. La suscripción devuelve una función para darse de baja.

```ts
import { subscribeBusinessEvents } from "@/lib/events/business";

const unsubscribe = subscribeBusinessEvents(
  { organizationId: ctx.organizationId, types: ["contact.created", "contact.updated"] },
  (event) => {
    if (event.version !== 1) return;
    // event.payload está tipado según event.type
  }
);
```

Si un consumidor recibe eventos sin tipar, puede usar `validateBusinessEvent(value)`
para verificar el sobre completo antes de despacharlo.

## Versionado

- El payload de cada tipo se valida con su esquema de versión registrado en
  `BUSINESS_EVENT_CATALOG`.
- Un cambio compatible (campo opcional nuevo) puede publicarse como la misma
  versión; un cambio incompatible exige una versión nueva en el catálogo.
- `findBusinessEventDefinition(type, version)` es la única fuente para resolver
  esquemas. No se publican tipos ni versiones no registrados.

## Outbox transaccional

Para que un evento no se pierda si el proceso muere después del commit, se registra
en `business_event_outbox` **dentro de la misma transacción** que modifica la
entidad. La migración `0137_business_event_outbox.sql` es aditiva y reversible; no
se ejecutó en producción.

`createContact` ya usa este patrón: construye el evento `contact.created` con
`createBusinessEvent`, lo pasa a `contactRepository.insert` y el repositorio
escribe `contact` y `business_event_outbox` en un solo `db.transaction`. Si falla
la inserción del outbox, la transacción completa se revierte y no queda contacto
huérfano.

El despacho es explícito y separado:

```ts
import { publishPendingOutboxEvents } from "@/lib/events/business";

const { published, failed } = await publishPendingOutboxEvents(50);
```

`publishPendingOutboxEvents` valida cada fila contra el catálogo, publica en el bus
in-process y marca `published`. Si la publicación falla, guarda el error, incrementa
`attempts` y reprograma con backoff exponencial acotado (`retryDelayMs`, máximo 60 s).
Las filas `failed` vuelven a reclamarse cuando llega su `next_attempt_at`.

## Estado de integración

Este catálogo **no está conectado todavía a todos los módulos**. Contactos ya
registra `contact.created` en el outbox transaccional; Inbox y Leads siguen emitiendo
sus eventos legacy y de auditoría. La instrumentación progresiva se hará módulo por
módulo sin cambiar los contratos HTTP ni el bus SSE existente.
