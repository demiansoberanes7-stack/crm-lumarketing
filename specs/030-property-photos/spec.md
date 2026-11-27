# 030 — Fotos privadas de propiedades

**Estado:** aprobado por la regla de máximo cuatro fotos y el modelo de inventario.

## Problema

La pantalla inmobiliaria necesita galerías persistentes, pero las fotos de catálogo actual son públicas. Una fotografía de un inmueble no debe poder servirse sin comprobar organización y permiso actual.

## Decisiones

- Tabla `property_photo`; no reutilizar `product_image` ni sus rutas públicas.
- Bytes bajo `MEDIA_DIR/{organizationId}/properties/{propertyId}/{photoId}.{jpg|png}`. La ruta persistida es relativa y se resuelve con `resolveMediaFile`.
- Solo JPG y PNG, verificados por firma real; máximo 10 MiB y cuatro filas por propiedad bajo advisory lock transaccional.
- No confiar en MIME/extensión declarados por el cliente. Nunca admitir SVG, HTML, GIF o WebP.
- Subir archivo antes de insertar metadatos; si falla la transacción, retirar el archivo. Al borrar, eliminar metadatos y después bytes.
- Alta/edición/borrado requieren administrador o asesor asignado. Lectura requiere administrador, asesor asignado o publicación activa visible.
- Contenido se sirve solo desde `GET /api/fotos/:photoId/contenido`, con lookup tenant-scoped y autorización actual, `private, no-store`, `nosniff` y MIME derivado de bytes almacenados.
- La primera foto queda como principal; si se borra la principal, la primera restante la reemplaza.

## API

- `GET/POST /api/propiedades/:id/fotos`
- `DELETE /api/fotos/:photoId`
- `GET /api/fotos/:photoId/contenido`
- DTO de foto contiene id, metadata, posición, principal y URL protegida; nunca incluye ruta de disco.

## Verificación

- Tests de firma/MIME, HTML renombrado, límite de bytes, quinta foto (incluyendo carreras), cruce tenant/asesor, URL privada y limpieza archivo/fila.
- Migración append-only, validación `db:guard`, suite y build.
