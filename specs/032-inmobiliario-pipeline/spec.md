# 032 — Pipeline inmobiliario

**Estado:** propuesto para el modelo ratificado 2026-11-19 en `COORDINACION/propuesta-modelo-inmobiliario.md`.

## Problema

El CRM no tiene un pipeline inmobiliario estructurado para acompañar el ciclo de vida de un lead desde el contacto inicial hasta el cierre (ganado o perdido). Se requiere un pipeline con etapas definidas, progresión controlada, condiciones de terminal y mecanismos de pérdida/ganancia que se integren con el módulo de leads existente, respeten el aislamiento por organización y permitan la asignación y reasignación de asesores.

## Decisiones

- Pipeline con clave `pipeline_key=inmobiliario` y etapas `nuevo → contactado → visita_agendada → visita_realizada → oferta → cerrado_ganado | perdido`; progresión solo al siguiente estado, sin saltos hacia adelante.
- `perdido` es terminal; requiere `lossReason` y no retorna a etapas anteriores.
- `cerrado_ganado` solo procede desde `oferta`; al cerrar crea/liga expediente y, si es renta, contrato de arrendamiento.
- `visitas` contrato: `retrasada` computada a read (`aprobada` con tiempo transcurrido y sin resultado); `booking_event` registra re-programación guardando nueva fecha, retorna `pendiente` con nueva programación.
- Solo administrador puede corregir etapa hacia atrás; la escritura de `stage_id` está guardada por `stage-history` en `leads`.
- `UNIQUE (organization_id, pipeline_key, stage_key)` en `pipeline_stage`; migración `0101` añade `pipeline_key`/`stage_key`, respalda filas legacy y crea el índice único + `pipelineKey`.
- Asesor asignado por `lead_asignacion_evento`; reasignación registrada en bitácora.
- Todas las queries usan `scoped()` y FKs compuestas por `organization_id`.

## API

- `GET/POST /api/leads` y filtros por `pipeline_key`
- `PATCH /api/leads/:id` — solo `stage_id` por gate `stage-history`; otros `stageId` escritos están prohibidos.
- `POST /api/leads/:id/asignar` — admin o self-assign; emite `lead_asignacion_evento`.
- `POST /api/leads/:id/visita/booking` — reserva/reescribe fecha; retorna `pendiente`.
- `GET /api/leads/:id` — incluye `retrasada` computada.
- `PATCH /api/leads/:id/perder` — requiere `lossReason`; terminal.
- `PATCH /api/leads/:id/ganar` — desde `oferta`; crea expediente + contrato renta si procede.

## Verificación

- Tests de progresión de pipeline, terminalidad, `lossReason`, `retrasada` computada, único compuesto, admin-only backward correction, asignación de asesor, integración rentada/cobranza, `db:guard`, typecheck, lint, build.