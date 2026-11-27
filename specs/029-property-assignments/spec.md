# 029 — Asignaciones históricas de propiedades

**Estado:** aprobado por el contrato de roles y la propuesta inmobiliaria ratificada.

## Problema

La política permite a un asesor editar propiedades asignadas, pero todavía no existe una fuente persistente de asignaciones. Sin un historial real, la política no se puede aplicar de forma segura ni se puede explicar quién asignó una propiedad.

## Decisiones

- Una propiedad puede tener varios asesores activos a la vez.
- Solo `administrador` puede asignar o cerrar una asignación.
- El destino debe ser miembro `member` (asesor) de la misma organización; nunca se acepta `organizationId` del cliente.
- Una asignación termina con `endedAt`; las filas cerradas permanecen como historial.
- La misma pareja propiedad/asesor no puede tener dos asignaciones activas. Repetir una asignación activa es idempotente.
- Un asesor ve publicaciones activas de la organización y, además, todas las publicaciones de sus propiedades asignadas. Solo edita propiedades asignadas.
- IDs ajenos/no existentes no se distinguen al consultar/modificar; consultas con `scoped()` y DTOs no exponen otras organizaciones.

## API

- `POST /api/propiedades/:id/asignaciones` — `{ userId }`; administrador asigna un asesor.
- `DELETE /api/propiedades/:id/asignaciones/:userId` — cierra la asignación activa; solo administrador.
- `GET /api/propiedades/:id/asignaciones` — administrador consulta historial y actor, fechas y asesor.
- Los listados/detalles existentes incluyen asignaciones activas. La política de edición del asesor se evalúa en servidor con la asignación consultada en la BD.

## Verificación

- Tests: denegar miembro/usuario de otra org, idempotencia de asignación, cierre histórico, asesor solo edita propiedades asignadas y puede consultar publicación asignada no activa.
- Migración append-only con índice único parcial e integridad tenant de la propiedad.
