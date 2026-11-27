# 026 — Autorización base por rol para Lumark Propiedades

**Estado:** primera capa aprobada por los contratos de producto; sin cambios de esquema.

## Problema

Better Auth entrega los roles heredados `owner` y `member`, mientras el producto inmobiliario usa los conceptos `administrador` y `asesor`. La interfaz puede ocultar controles, pero las rutas del servidor necesitan una política explícita y segura que no trate roles desconocidos como autorizados.

## Decisiones

- `owner`, `admin` y `administrador` se normalizan a `administrador`.
- `member` y `asesor` se normalizan a `asesor`.
- Cualquier valor desconocido se rechaza; la autorización falla cerrada.
- `administrador` puede ejecutar acciones dentro de la organización autenticada. La política no sustituye `organizationId`, `scoped()` ni la validación de pertenencia del recurso.
- `asesor` puede ver publicaciones activas; también puede ver y editar una propiedad asignada a su propio usuario. No puede asignar, borrar ni cambiar permisos.
- Las acciones de asesor para otros recursos quedan denegadas hasta que sus reglas de dominio estén definidas y probadas. La matriz visual no es autoridad de seguridad.
- El permiso de `administrador` no eleva por sí solo el `owner` requerido por las operaciones de plataforma existentes (`withOwner`).

## Aceptación

1. La capa pura normaliza roles actuales y canónicos.
2. Roles desconocidos y datos de recurso faltantes nunca conceden acceso a asesor.
3. Las políticas de propiedades cumplen los límites de estado activo y asignación.
4. La capa no contiene acceso a base de datos ni sustituye el filtro de organización en cada ruta.
5. Pruebas unitarias cubren concesiones, denegaciones y casos negativos.
