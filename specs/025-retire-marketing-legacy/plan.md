# Implementation Plan: Retiro de marketing heredado y embudo comercial

**Branch**: `limpieza` | **Date**: 2026-11-19 | **Spec**: `spec.md`

## Summary

Retirar GA4, Ads/CAPI, experimentos, Marketplace y costos heredados del producto visible y del runtime, conservar la dashboard general y `commercial` CRM (ventas/embudo/cotizaciones) e incorporar una migración nueva append-only para tablas legacy.

## Technical Context

**Language/Version**: TypeScript 5.9 / Node 24, Next.js 15 App Router.  
**Primary Dependencies**: Next.js, Drizzle ORM/Kit, Better Auth, Zod, Vitest, pnpm.  
**Storage**: PostgreSQL 16; migraciones versionadas en `drizzle/`.  
**Testing**: `pnpm typecheck`, `pnpm lint`, Vitest, `pnpm db:guard`, `pnpm build`; E2E con mocks para UI observable cuando aplique.  
**Target Platform**: monolito self-hosted.  
**Performance Goals**: no degradar dashboard; query read-only continúa con timeout de 15s y caché 60s.  
**Constraints**: multi-tenancy por `scoped()`/`organization_id`; no revelar integración cifrada; no editar migraciones aplicadas. `pnpm db:generate` está bloqueado por historia parcial de snapshots (ver research); migración SQL manual y journal append-only se usan solo con diff/revisión estática y `db:guard`.  
**Scale/Scope**: dashboard/embudo, superficies GA4/Ads/legacy comercial y tablas de su propiedad; sin modificar auth, agenda, correo individual, cotizaciones, finanzas, contactos, leads, propiedades futuras ni inventario/fotos de catálogo.

## Constitution Check

- **I seguridad:** no exponer secretos; credenciales Ads/GA4 legacy se quedan cifradas/inertes.
- **II soberanía:** eliminar dependencias runtime de Ads/GA4/CAPI; no se añade proveedor.
- **III tenant:** funnel/dashboard permanecen scoped por organización.
- **IV idempotencia:** no cambiar creación de leads/cotizaciones/pagos; eliminar solo generadores de reportes/ingestas legacy.
- **V/IX verificación:** gate técnico y comprobar manualmente que el UI/dashboard no invoque APIs retiradas.
- **VI specs antes de código:** spec/plan/tasks preceden esta capa. Cambios DDL quedan append-only.
- **VIII foco vertical:** las métricas preservadas apoyan ventas inmobiliarias. Ads/experimentos/costos de servicios y analytics GA4 no pertenecen al dominio ratificado.
- **Gate:** pasa con límites anteriores; el cambio no crea funcionalidad observable nueva excepto quitar superficies fuera de alcance.

## Research/design decisions

1. Conservar `commercial/query.ts` como agregador de ventas/pipeline sobre `lead_stage_event`, `quote`, `payment`, `expense`, `contact` y mensajes; eliminar filtros/categorías que consultan tablas a retirar.
2. `CommercialSection` del dashboard queda como embudo de ventas. El resto de la dashboard conserva los departamentos actuales; se elimina la sección de Ads/GA4/CAPI y sus llamadas.
3. El route `/api/commercial` continúa read-only/withAuth con período validado; MCP `get_commercial_metrics` sigue usando el mismo resultado conservado.
4. GA4 se oculta por retirar su opción del Marketing Hub/Connections y detener routes/data-fetches. Integrations genéricas solo permiten otros proveedores aprobados. Los JSON legacy cifrados de `integration` no se borran en esta migración.
5. El runtime de Ads/attribution incluye `instrumentation`, `inbox/ingest`, `lead-activity`, `stage-history`, dashboard queries/errors, diagnostics, MCP settings, APIs y UI; quitar estas conexiones conservando receipt/normalización de eventos y el campo org acquisition channel que alimenta el funnel.
6. `product_cost_line` (recetas de costo de producto) y `service_cost` (costos planos heredados) se eliminan; el catálogo/productos/fotos permanecen sin métricas de receta. Los módulos de supply/service order/marketplace se tratarán en sus slices acordados y se revisarán antes de la migración DDL final.
7. Migración `0094_remove_marketing_legacy.sql`: orden de DROP según FKs y nombres observados en schema y migraciones; nunca tocar SQL histórico. Antes de ejecutarla, inspeccionar `pg_constraint` local, revisar que no queden referencias en schema/runtime y correr `db:guard`.

## Project Structure

```text
specs/025-retire-marketing-legacy/
├── spec.md
├── plan.md
├── research.md
└── tasks.md

src/app/(app)/settings/marketing/*        # retirar UI Ads/GA4 o redirigir/ocultar sección
src/app/api/analytics/*                   # retirar API GA4 activa
src/app/api/ads/*, src/app/api/google-ads/*, src/app/api/settings/capi/*
src/app/api/commercial/*                  # conservar solo métricas CRM
src/components/dashboard/*                # conservar dashboard general + funnel
src/server/commercial/query.ts             # agregador conservado de embudo/ventas
src/server/dashboard/{query,errors}.ts      # SQL sin CAPI/Ads/service-cost
src/server/{ads,attribution}/               # retirar adaptadores no usados
drizzle/0094_remove_marketing_legacy.sql
```

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| SQL de migración escrito manualmente en lugar de `db:generate` | Drizzle snapshots solo llegan a `0004`, y después de reparar `0004` Drizzle propone crear `acquisition_channel` ya existente | aceptar la propuesta puede crear estructura duplicada; no se acepta diálogo ni se edita migración aplicada. SQL será exacto y `db:guard` + migración local verifican su orden |
