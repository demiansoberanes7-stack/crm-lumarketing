# Tareas — Pipeline inmobiliario

- [ ] T001 Añadir `pipeline_key` y `stage_key` a tabla `pipeline_stage`; migración `0101` append-only, backfill legacy filas con `stage_key` distinto por organización, crear índice único `(organization_id, pipeline_key, stage_key)` e índice `pipelineKey`.
- [ ] T002 Implementar biblioteca de etapas `src/lib/pipeline-inmobiliario/stages.ts` con stage_keys estáticos para `inmobiliario`: `nuevo`, `contactado`, `visita_agendada`, `visita_realizada`, `oferta`, `cerrado_ganado`, `perdido`.
- [ ] T003 Implementar servicio de pipeline `src/server/pipeline-inmobiliario/service.ts`: progresión controlada, `perdido` requiere `lossReason`, `cerrado_ganado` solo desde `oferta`, `retrasada` computada, `booking_event`, asignación de asesor vía `lead_asignacion_evento`.
- [ ] T004 Implementar rutas API: `POST /api/leads/:id/avanzar`, `POST /api/leads/:id/perder`, `POST /api/leads/:id/ganar`, `POST /api/leads/:id/visita/booking`, `GET /api/leads/:id`, `PATCH /api/leads/:id/asignar`; reutilizar gate `stage-history` para protección de `stage_id`.
- [ ] T005 Probar progresión de pipeline, terminalidad, `lossReason`, `retrasada` computada, único compuesto, admin-only backward correction, asignación de asesor, `db:guard`, typecheck, lint, build.
- [ ] T006 Actualizar `COORDINACION/00-contratos.md` y docs de la instancia con el pipeline inmobiliario.
- [ ] T007 Ejecutar `pnpm db:guard`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` y verificar todo verde.