# Catálogo tipado de eventos empresariales

> Especificación ligera. No conecta aún todos los módulos al bus de eventos.

## Alcance

Definir un sobre común y versionado para eventos de negocio, con payload validado por esquema Zod, publicación y suscripción in-process por organización.

## Eventos iniciales

- `contact.created`
- `contact.updated`
- `message.received`
- `lead.created`
- `lead.stage.changed`

## Criterios

- Todo evento lleva `eventId`, `type`, `version`, `organizationId`, `occurredAt`, `source`, `correlationId` y `payload`.
- El catálogo es la única fuente de tipos/versiones y esquemas; un tipo o versión no registrado se rechaza.
- Publicar valida antes de emitir; consumir permite filtrar por empresa y tipo.
- Documentación en `docs/architecture/BUSINESS_EVENTS.md`.
- Pruebas en `tests/unit/business-events.test.ts`.

## Fuera de alcance

- Instrumentar todos los módulos productores.
- Persistencia, colas externas o sustituir el bus SSE actual.
