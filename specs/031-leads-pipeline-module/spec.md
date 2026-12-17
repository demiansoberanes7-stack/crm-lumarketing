# Módulo de leads y pipelines comerciales

> Especificación breve del refactor sin cambio de comportamiento ni de datos.

## Alcance

Separar definiciones de pipelines, reglas de transición, persistencia y servicios de aplicación en `src/modules/leads/`. La puerta física de `lead.stage_id` sigue en `src/server/leads/stage-history.ts` para conservar el guardián de fuente y los mocks existentes.

## Criterios

- Definiciones y reglas puras viven en `domain/`; persistencia y efectos en `infrastructure/`; orquestación en `application/`.
- `transitionLeadStage` usa `BusinessContext` y permisos centralizados antes de delegar a la puerta única.
- Las etapas y datos existentes no se modifican; los consumidores actuales conservan sus firmas.
- Pruebas: `tests/unit/leads-module.test.ts` (transiciones principales y contexto).

## Estado

- [x] Dominio: definiciones de etapas, reglas de perdido/ganado y prioridades.
- [x] Infraestructura: adaptadores a los servicios legacy.
- [x] Aplicación: transición y listado con contexto empresarial.
- [x] Pruebas unitarias y gates.
