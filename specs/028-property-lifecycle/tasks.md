# Tareas — Ciclo de vida de publicaciones

- [x] T001 Modelar evento append-only en Drizzle y migración `0096`.
- [x] T002 Implementar y probar la máquina pura de transiciones.
- [x] T003 Implementar servicio transaccional con bloqueo, tenant y `expectedStatus`.
- [x] T004 Publicar ruta autenticada para actualizar estado con motivo.
- [x] T005 Verificar transición/evento, rutas, aislamiento y gate técnico.

## Resultado verificado

- `property_listing_event` y la migración `0096_property_listing_events.sql` quedaron aplicadas en `lumark`.
- `PATCH /api/publicaciones/:id/estado` actualiza estado e historial en la misma transacción; `expectedStatus` obsoleto produce conflicto, las filas de otro tenant quedan en 404 y la ruta administrativa no acepta asesor.
- `rentada` queda bloqueada con `contract_required` hasta que exista la creación/activación atómica del contrato.
- Tests de transiciones y ruta pasan; gate actual: 186 archivos / 1763 pruebas, typecheck/lint/db:guard/build correctos (5 warnings no bloqueantes de `<img>` en UI).
