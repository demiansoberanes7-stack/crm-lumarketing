# Plan — Asignaciones de propiedades

1. Crear tabla `property_assignment` con FK compuesta al inmueble, actor/asesor, fechas e índices org-first.
2. Implementar service transaccional de asignar/cerrar/listar historial; validar membresía asesor con `organization_id` de sesión.
3. Integrar asignaciones activas en DTO/listado/detalle y en el scope visible de asesor.
4. Aplicar `puede(session, "editar", "propiedad", context)` a PATCH usando una asignación recuperada del servidor.
5. Añadir rutas de gestión e historial; asignación activa repetida devuelve el mismo registro.
6. Añadir `0097_property_assignments.sql`, aplicar localmente y pasar tests/gate.
