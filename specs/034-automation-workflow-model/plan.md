# Plan — Prompt 37

## Intervención 1: contrato puro y validador de grafos

- **Archivos:** `src/lib/automation-workflows.ts`, tests nuevos.
- **Criterios:** Zod estricto; pares type/subtype compatibles; config de triggers/conditions/actions; referencias/IDs, único trigger, DAG y alcanzabilidad validados.
- **Riesgo:** cambios en editor y datos antiguos. El lector legacy no se vuelve estricto.
- **Prueba:** unitarias de grafos válidos/rotos y typecheck.

## Intervención 2: tablas, migración y servicio de versiones

- **Archivos:** `src/lib/db/schema.ts`, `src/lib/db/ids.ts`, migraciones 0140/0141 y journal, `src/server/automation-flows/service.ts`.
- **Criterios:** tenant-scoped, versiones, import legacy idempotente, snapshot publicado inmutable, nuevo borrador al publicar.
- **Riesgo:** DB/compatibilidad; DDL solo aditivo; no se toca producción.
- **Prueba:** pruebas de repositorio/servicio con dos tenants y migración temporal en `zorro_test`.

## Intervención 3: API y conexión con el editor existente

- **Archivos:** `/api/automation-flows`, endpoint de publicación, `automation-flows-client.tsx`.
- **Criterios:** PUT guarda borrador, publicación explícita, GET carga borradores/metadata; ejecución consulta solo versiones activas.
- **Riesgo:** la UI ya existe y debe seguir leyendo flows; conservar el DTO.
- **Prueba:** rutas autenticadas, versiones que cambian, publicación, aislamiento y `automation-flows.test.ts`.

## Cierre

Actualizar `docs/PROGRESS.md`, `docs/architecture/DECISIONS.md`, `docs/development/{PROGRESS,DECISIONS,CHANGELOG}.md`, `specs/README.md` y gates. No avanzar al Prompt 38 en esta intervención.
