# 031 — Titulares y cotitulares (partes inmobiliarias)

**Estado:** aprobado por la relación N:M inmueble–titulares ratificada el 2026-11-19.

## Problema

El inventario ya existe, pero falta la titularidad: una propiedad puede tener varios titulares o cotitulares y una misma persona puede participar en varios inmuebles. Los datos fiscales (RFC/CURP) son sensibles y no pueden exponerse en claro ni en los DTO ordinarios.

## Decisiones

- `parte_inmobiliaria` es la identidad civil/comercial; enlace opcional a `contact` (no se duplica RFC/CURP en un lead).
- `propiedad_titular` es N:M con porcentaje y vigencia opcionales; nunca se inventa 100 % al migrar.
- RFC y CURP se cifran en reposo con AES-256-GCM (cipher/iv/tag por campo); el DTO ordinario solo expone `rfcMasked`/`curpMasked`.
- Revelar el valor completo es acción de administrador, exige motivo y deja fila en `acceso_bitacora`; el asesor nunca lo obtiene.
- `acceso_bitacora` es append-only, sin copia del valor leído.
- Alta/edición/asignación/borrado y revelado: solo administrador. Lectura de partes: administrador o asesor (enmascarada).
- Todo query usa `scoped()` y FKs compuestas por organización.

## API

- `GET/POST /api/partes`
- `GET/PATCH /api/partes/:id`
- `POST /api/partes/:id/revelar` (`{ fields: ["rfc","curp"], reason }`)
- `GET/POST /api/propiedades/:id/titulares`
- `DELETE /api/propiedades/:id/titulares/:parteId`
- El DTO de propiedad incluye `owners[]` con metadatos no fiscales.

## Verificación

- Tests de cifrado/enmascaramiento, reveal auditado, negación a asesor, cruce tenant, N:M, porcentaje/vigencia inválidos y unicidad.
- Migración append-only, `db:guard`, suite y build.
