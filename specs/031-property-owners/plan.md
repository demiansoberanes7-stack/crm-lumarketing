# Plan — Titulares y cotitulares

1. Añadir `parte_inmobiliaria`, `propiedad_titular` y `acceso_bitacora`; unique `(organization_id, id)` en `contact` para FK compuesta; migración `0099_property_owners.sql`.
2. Helper de cifrado por campo y enmascaramiento; DTO con `rfcMasked`/`curpMaskad`.
3. Servicio de partes: alta, detalle, listado, edición, reveal auditado.
4. Servicio de titularidad N:M: asignar, listar, retirar; integrar `owners[]` en el DTO de propiedad.
5. Rutas `/api/partes`, `/api/partes/[id]`, `/api/partes/[id]/revelar`, `/api/propiedades/[id]/titulares`.
6. Aplicar migración, `db:guard`, typecheck, lint, tests y build.
