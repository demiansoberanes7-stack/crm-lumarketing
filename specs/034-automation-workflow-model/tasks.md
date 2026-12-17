# Tareas — Prompt 37

- [x] 37.1 Definir contrato Zod/versionado y validador DAG compatible con el editor actual. `src/lib/automation-workflows.ts`; 9 tests pasan.
- [x] 37.2 Añadir modelo Drizzle y migraciones aditivas `0140`/`0141`; `db:guard` y `pnpm db:migrate` pasan en `zorro_test`; `pg_class` confirma ambas tablas.
- [x] 37.3 Implementar import legacy idempotente, persistencia de borradores y publicación inmutable por tenant; preservar IDs y el runner.
- [x] 37.4 Adaptar API/editor para guardar y publicar por separado; runner lee la versión publicada activa.
- [x] 37.5 Probar aislamiento y FK tenant, invalidación de grafos, compatibilidad legacy, borrador/publicación y no ejecución de borradores.
- [x] 37.6 Actualizar progreso, decisiones y changelog; ejecutar gates. `db:guard`, typecheck, lint (0 errores), full unit suite (2,513 passed; 2 skipped por DB flag) y build pasan.
