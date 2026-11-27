# Tasks: Retiro de marketing heredado y embudo comercial

**Input**: `spec.md`, `plan.md`, `research.md`  
**Prerequisite**: decision owner captured in `COORDINACION/decisiones-producto.md`.

## Phase 1: Surface and API removal

- [x] T001 [US1] Remove GA4 card/form state, fetches, tests, and saves from `src/components/settings/marketing-client.tsx`.
- [x] T002 [P] [US1] Remove GA4 from `src/components/settings/connections-client.tsx` and `src/server/connections/status.ts` payload.
- [x] T003 [P] [US1] Remove GA4 presentation and endpoint fetch from dashboard; preserve all non-marketing dashboard departments.
- [x] T004 [P] [US1] Restrict integration management to non-retired providers; preserve automation rules data behavior.
- [x] T005 [US1] Remove GA4 fetch/enrichment from `/api/commercial`.
- [x] T006 [P] [US1] Remove `/api/analytics/*` endpoints/components; legacy page redirects without provider calls.

## Phase 2: CRM commercial funnel only

- [x] T007 [US2] Simplify `CommercialFilters` and `queryCommercial()` to tenant-scoped CRM metrics, funnel, response time and data quality; no campaigns/attribution/service-cost/experiment/marketplace reads.
- [x] T008 [P] [US2] Remove campaign, service-cost and marketplace CRUD routes and their serializers/tests.
- [x] T009 [US2] Change `/commercial` from legacy registration forms to a funnel view; remove unused registration forms.
- [x] T010 [US2] Trim `CommercialSection` to funnel content and remove campaign explorer/ads UI.
- [x] T011 [US2] Keep MCP `get_commercial_metrics` using the simplified CRM return, no legacy payload dependencies.

## Phase 3: Dashboard and source disconnects

- [x] T012 [US1] Remove advertising/attribution area from dashboard UI and remove related CTE/JSON from `src/server/dashboard/query.ts`, preserving all remaining dashboard fields.
- [x] T013 [US1] Remove CAPI detail query/type from `src/server/dashboard/errors.ts` and update dashboard health UI/types.
- [x] T014 [P] [US1] Remove attribution writes/reports from inbox and lead-stage writers, preserving contact/channel derivation and atomic lead history.
- [x] T015 [P] [US1] Remove Ads/attribution pollers, services, API/settings surfaces and MCP connection descriptions; keep general integrations/auth.
- [x] T016 [P] [US2] Remove catalog product cost recipe API/UI/service as scoped while keeping product list, stock, image upload/share and `product_image`.
- [x] T017 [US2] Remove ad/attribution/CAPI/experiment/marketplace-order/service/product-cost schema definitions and ID prefixes after all code references are gone. `marketplace_credentials` stays until its active connector is retired.

## Phase 4: Database retirement

- [x] T018 [US3] Add append-only `drizzle/0094_remove_marketing_legacy.sql`, ordered by FK dependencies after local constraint inspection.
- [x] T019 [US3] Append `0094` to `drizzle/meta/_journal.json`; do not edit any applied SQL or migration snapshots other than proven metadata repair.
- [x] T020 [US3] Run `pnpm db:migrate`, verify retired-table absence and retained-table presence in local Postgres, then run `pnpm db:guard`.
- [x] T021 [US3] Update README, architecture and coordination status for active scope; detailed inherited docs remain explicitly historical references.

## Phase 5: Verification

- [x] T022 [US1] Add/adjust tests asserting GA4 and legacy commercial routes are absent/404 without external calls.
- [ ] T023 [US2] Test commercial funnel with empty and populated tenant-scoped event data; ensure no ads/legacy table dependency.
- [ ] T024 [US2] Test dashboard returns core finances/projects/tasks/funnels/health with legacy feature datasets absent.
- [x] T025 [US3] Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm db:guard` and `pnpm build`; E2E/mock UI validation remains pending.
- [ ] T026 [US3] Record evidence, review residual searches of removed symbols/routes/schema, and request independent IA-2 audit.

## Estado verificado 2026-11-20

- Migración `0094` aplicada a PostgreSQL 16 (`lumark`); preflight tenía 0 filas en las 15 tablas eliminadas.
- Postflight: 15 tablas retiradas ausentes; `catalog_product`, `product_image`, `acquisition_channel` y `marketplace_credentials` presentes.
- Regresión `marketing-retirement.test.ts`: 12 casos de rutas legacy ausentes, ausencia de lecturas activas y preservación del catálogo/integración.
- Gate más reciente: 186 archivos / 1763 pruebas, typecheck, lint, `db:guard` y build. Pendientes de este spec: pruebas conductuales DB del query comercial/dashboard y auditoría IA secundaria.
