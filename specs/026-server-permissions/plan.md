# Plan — Autorización base por rol

## Alcance

Agregar una política pura de autorización en servidor que traduzca los roles de Better Auth y formalice los permisos ya ratificados para administración y propiedades. No modifica membresías, base de datos, rutas existentes ni decisiones de la UI.

## Diseño

- `src/server/permisos/policy.ts` contiene las acciones, recursos, traducción de roles y evaluación determinista.
- `owner/admin/administrador` se tratan como administrador del negocio; `member/asesor` como asesor.
- La autorización de asesor exige contexto de propiedad obtenido del servidor. No acepta un estado ni una asignación proporcionados por el cliente.
- La propiedad multi-tenant y las membresías siguen comprobándose en los servicios/rutas con `organizationId` y `scoped()`.
- Los permisos de asesor sobre otros recursos se mantienen denegados por defecto hasta publicar sus reglas.

## Verificación

- Tests unitarios para equivalencias de rol, permisos válidos y denegaciones.
- `pnpm typecheck`, `pnpm lint` y `pnpm test`.
