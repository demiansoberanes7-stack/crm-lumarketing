# Tareas — Asignaciones de propiedades

- [x] T001 Añadir `property_assignment`, IDs e índices/FK tenant.
- [x] T002 Implementar servicio de asignación, cierre e historial con validación de membresía.
- [x] T003 Incluir asignaciones en DTOs y ampliar la visibilidad de asesor solo a sus inmuebles.
- [x] T004 Autorizar PATCH de propiedad por asignación consultada en servidor.
- [x] T005 Publicar endpoints GET/POST/DELETE de asignaciones y tests de autorización/idempotencia.
- [x] T006 Crear/aplicar `0097`, ejecutar tests, db:guard, typecheck, lint y build.

## Resultado

- Asignación activa repetida devuelve el mismo registro; al cerrarla conserva actor, fecha y motivo y permite asignarla de nuevo.
- El asesor ve publicaciones activas y publicaciones de propiedades asignadas; la edición requiere asignación activa consultada en servidor. Admin gestiona el historial.
- Verificación DB transaccional con rollback: el índice rechaza asignación activa duplicada, el cierre conserva filas históricas y permite una asignación activa nueva.
- Gate: 186 archivos / 1763 pruebas, typecheck, lint, `db:guard` y build pasan; lint/build mantienen cinco avisos de `<img>` en el UI nuevo.
