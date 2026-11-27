# Plan — Inventario inmobiliario inicial

## Estructura

- Añadir tablas Drizzle `property` y `property_listing` con claves/índices tenant-first y constraint compuesto que vincula la publicación con su inmueble en la misma organización.
- Añadir prefijos de ID estables `prop` y `pub`.
- Escribir `drizzle/0095_property_inventory.sql` de forma manual porque los snapshots históricos del repo no son confiables; no aceptar propuestas del generador que recreen tablas existentes.
- Crear schema Zod, servicio server-side y rutas `GET/POST /api/propiedades`, `GET/PATCH /api/propiedades/:id` de acuerdo con el contrato publicado.
- Las query scopes se derivan exclusivamente de sesión; filtro de asesor restringe a publicación activa y las mutaciones de este slice son administrativas.

## Orden de implementación

1. Schema, IDs y migración append-only.
2. Validación Zod y consulta/DTO tenant-scoped.
3. Alta transaccional de inmueble+publicación y PATCH físico parcial.
4. Pruebas de aislamiento, rol, estado, transacción y segunda operación simultánea.
5. Aplicar migración local, ejecutar el gate y reportar el contrato listo a la IA frontend.

## Riesgos y límites

- El `areaM2` numeric se serializa como número seguro solo al mapear el DTO.
- Los ID ajenos y ausentes se proyectan al mismo `404`.
- No se sirve ubicación sensible ni se expone ruta de media; las fotos privadas requieren el próximo slice.
- El formulario UI legado usa `priceMXN`; el contrato autoritativo usa `{ priceCents, currency }`.
