# Tareas

- [x] `BusinessContext` y `withBusinessContext` con verificación de membresía y rechazo de tenant cruzado.
- [x] `authorizeResource`, `authorizationScope`, `authorizeContact` y `authorizeManagerRole`.
- [x] Guardas aplicadas en 17 rutas de contactos, conversaciones y pipelines.
- [x] Contratos, manifiestos y validación de grafo en `src/modules/shared/**`.
- [x] Convenciones documentadas en `docs/architecture/MODULE_CONVENTIONS.md`.
- [x] Primera rebanada de `src/modules/contacts/**` y adaptador en `src/server/contacts.ts`.
- [x] Tests unitarios de contexto, permisos, guardas y grafo; gates técnicos verdes.
- [x] R-01: test de arquitectura que escanee imports reales y escrituras de tabla ajena (`module-boundaries.test.ts`).
- [x] R-02: `errors`/`events` del kernel y contratos por dominio (`shared-kernel.test.ts`).
- [ ] Re-ejecutar E2E `projects-tasks`: bloqueado; requiere BD aislada `zorro_test` y app viva con mocks.
- [ ] Verificación en vivo/SPEC-023: bloqueada; requiere acceso operativo.
