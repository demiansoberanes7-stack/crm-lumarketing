# Plan — Ciclo de vida de publicaciones

1. Añadir tabla `property_listing_event` con `organization_id`, FK compuesta a la publicación, estado anterior/nuevo, actor, motivo y timestamp.
2. Crear transición pura `canTransitionPropertyListing` y tests de tabla de estados.
3. Crear servicio transaccional: lock de publicación scoped, comprobar estado esperado, validar operación, actualizar y appendear evento.
4. Publicar ruta `PATCH /api/publicaciones/:id/estado` con `withAuth`, permiso de administrador y Zod.
5. Añadir `0096_property_listing_events.sql`, aplicarla en local y verificar que estado/evento cambian en conjunto.

La interfaz no persiste estado directamente; debe usar esta ruta. `rentada` espera el slice de contratos.
