# Tareas — Inventario inmobiliario inicial

- [x] T001 Añadir modelos Drizzle de inmueble/publicación e IDs de dominio.
- [x] T002 Crear y aplicar migración append-only con unicidad y claves tenant.
- [x] T003 Implementar schemas Zod y servicio de listado/detalle, con `scoped()` y DTO estable.
- [x] T004 Implementar `GET/POST /api/propiedades`, `GET/PATCH /api/propiedades/:id` y `POST /api/propiedades/:id/publicaciones` según contrato.
- [x] T005 Probar validación, `404` tenant, asesor vs administrador, estados y publicaciones venta/renta simultáneas.
- [x] T006 Ejecutar typecheck/lint/tests/db:guard/build y entregar contrato a la IA frontend.

## Resultado

- `0095_property_inventory.sql` aplicado a `lumark` en PostgreSQL 16.
- Prueba transaccional de DB (rollback final): venta+renta simultáneas aceptadas, segunda publicación abierta de la misma operación rechazada y FK compuesta rechaza cruce de organización.
- Rutas autenticadas; el tenant/actor salen de sesión; asesor solo lee publicaciones activas; alta/edición/publicaciones requieren administrador. Venta y renta se gestionan como ofertas separadas.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (186 archivos / 1763 pruebas), `pnpm db:guard` y `pnpm build` pasan. Persisten cinco avisos de `<img>` en el UI nuevo.

## Siguiente slice

Historial de asignaciones para permisos de asesor, transiciones auditadas de publicaciones y fotos privadas (máximo cuatro por inmueble). No habilitar cambios de estado desde la UI hasta que exista la ruta de transición.
