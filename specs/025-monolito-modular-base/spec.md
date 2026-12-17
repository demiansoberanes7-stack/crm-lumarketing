# Bases del monolito modular: contexto, permisos y kernel

> Especificación **escrita a posteriori** (2026-12-15): documenta código ya implementado en la sesión; no fue diseño previo.
> Iniciativas: R-01 y R-02 (parciales). Habilita R-08, R-10 y R-11.

## Alcance

Establecer las bases compartidas que permitan migrar dominios sin romper contratos: un `BusinessContext` verificado, autorización por recurso, un shared kernel mínimo y convenciones de módulo. No mueve dominios completos ni cambia permisos.

## Criterios de aceptación

- `requireSession()` y `withBusinessContext()` resuelven empresa activa desde la membresía en BD; un `organizationId` del cliente distinto se rechaza con `cross_organization`.
- `PERMISSION_MATRIX` sigue siendo la única fuente; `authorizationScope`, `authorizeResource`, `authorizeContact` y `authorizeManagerRole` centralizan ámbito, propiedad y rol sin crear permisos nuevos.
- Las 17 rutas auditadas de contactos, conversaciones y pipelines conservan status/cuerpos y solo adoptan los wrappers centralizados (`ENDPOINT_GUARDS.md`).
- `src/modules/shared` expone contratos puros, `defineModule`, `validateModuleGraph` y `canImport`; `MODULE_CONVENTIONS.md` define capas, `owns`, `public.ts` y reglas de importación.
- Todo módulo nuevo declara recursos propios y una API pública explícita; la ruta antigua sobrevive solo como adaptador temporal.
- Gates: `db:guard`, typecheck, lint (3 advertencias preexistentes), tests, build; `git diff --check` limpio.

## Fuera de alcance

- R-11 en base de datos (FK compuestas/RLS).
- Unificación de auditoría IA/MCP (R-10) y registro de integraciones (R-07/R-08), cubiertas en specs propias.
- Publicación en producción (SPEC-023).

## Evidencia

`src/lib/tenant/context.ts`, `src/lib/tenant/request-context.ts`, `src/lib/auth/resource-access.ts`, `src/modules/shared/**`, `docs/architecture/ENDPOINT_GUARDS.md`, `tests/unit/{tenant-context,resource-access,endpoint-guards-unauthorized,module-graph}.test.ts`.
