# Plan — Pipeline inmobiliario

1. Añadir `pipeline_key` y `stage_key` a `pipeline_stage`; migración `0101` añade columnas, respalda filas legacy con `stage_key` distinto por organización, crea `UNIQUE (organization_id, pipeline_key, stage_key)` e índice `pipelineKey`.
2. Biblioteca de etapas en `src/lib/pipeline-inmobiliario/stages.ts` con `stage_key` estáticos para `inmobiliario`: `nuevo`, `contactado`, `visita_agendada`, `visita_realizada`, `oferta`, `cerrado_ganado`, `perdido`.
3. Servicio de pipeline en `src/server/pipeline-inmobiliario/service.ts`: progresión, pérdida, ganancia, `retrasada` computada, asignación de asesor, `booking_event`.
4. Rutas: `POST /api/leads/:id/avanzar`, `POST /api/leads/:id/perder`, `POST /api/leads/:id/ganar`, `POST /api/leads/:id/visita/booking`, `GET /api/leads/:id`, `PATCH /api/leads/:id/asignar`.
5. Reutilizar gate `stage-history` (`src/server/leads/stage-history.ts`) que solo permite write de `stage_id`; prohibir otros `stageId` writes.
6. Aplicar migración, `db:guard`, typecheck, lint, tests y build.