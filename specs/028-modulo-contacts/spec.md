# Módulo Contactos

> Especificación iniciada durante la implementación (2026-12-15): la primera rebanada ya estaba escrita; las tareas pendientes se ejecutan en esta sesión.
> Iniciativa: migración del dominio Contactos a la arquitectura modular base (R-02).

## Alcance

Separar validaciones, reglas de negocio, persistencia y casos de uso de contactos sin romper ningún contrato HTTP, MCP ni de los consumidores internos. La ruta `src/server/contacts.ts` permanece como adaptador temporal hasta que deje de tener consumidores.

## Criterios de aceptación

- `src/modules/contacts` contiene `manifest.ts`, `domain/`, `application/`, `infrastructure/`, `presentation/` y `public.ts`, sin carpetas vacías; `owns` declara los recursos propios y `dependsOn` las dependencias reales.
- `domain/` no importa Drizzle, Next, React, `fetch`, proveedores ni otros módulos; `application/` recibe `BusinessContext` y no `organizationId` del body.
- `infrastructure/` implementa repositorios con `scoped()`; `public.ts` exporta DTO/casos de uso, nunca filas ORM ni repositorios; los consumidores externos importan solo `public.ts`.
- Se migran `createContact`, `updateContact`, `deleteContact`, `addContactNote`, `serializeContact`, listado, notas, import/export y movimientos de pipeline, preservando códigos de error, efectos secundarios, webhook, auditoría y formas de respuesta.
- Los 8 consumidores que hoy importan `@/server/contacts` pasan a `@/modules/contacts/public`; el re-export temporal se elimina al terminar.
- `module-graph.test.ts` usa el manifiesto real y `canImport` en las fronteras nuevas; hay tests de escrituras y regresión de contratos.
- Gates: `db:guard`, typecheck, lint, tests, build y `git diff --check`.

## Fuera de alcance

- Mover otros dominios o cambiar la semántica de permisos.
- R-12 (divergencia `borrador` del catálogo) y R-11 (aislamiento en BD).

## Evidencia

`src/modules/contacts/**`, `src/server/contacts.ts`, `src/app/api/contacts/**`, `tests/unit/contacts-*.test.ts`, `docs/architecture/MODULE_CONVENTIONS.md`.
