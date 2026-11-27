# Research — 025 Retiro de marketing heredado

**Fecha:** 2026-11-19. Revisión estática del estado de trabajo en rama `limpieza`.

## Hallazgos observados

1. GA4 visible/ejecutado desde `settings/marketing`, `connections-client`, `dashboard/marketing-section`, `/api/analytics/dashboard` y `/api/commercial`. El route genérico `/api/integrations/[provider]` admite ga4, Google Ads y Meta Ads; `/test` mantiene una whitelist propia.
2. La dashboard principal tiene una sección marketing independiente y un bloque ads CAPI. La sección `CommercialSection` del dashboard solo muestra `data.embudo`, así que puede conservarse sin CampaignExplorer.
3. `commercial/query.ts` agrupa consultas CRM con campaign, campaignInsight, attribution, serviceCost, experiment y marketplaceOrder en un solo retorno; `CommercialHub` expone tabs/forms para esos datos. La ruta `/commercial` actualmente ofrece solo esos formularios de registro legacy.
4. `campaign`, `campaign_insight`, `ad_set`, `ad_creative`, `ad_attribution`, `attribution_event`, `conversion_event`, `capi_settings`, `google_ads_metric`, `experiment`, `experiment_variant`, `experiment_observation`, `service_cost` y `product_cost_line` son tablas Drizzle. Relaciones dentro del bloque ad/experiment: adSet/campaign/adCreative, attributionEvent→campaign/offer/adCreative y experiment→campaign/offer con variants/observations. Drop hijos primero.
5. El funnel principal usa estados de `lead_stage_event`, quotes y pagos. `lead-activity` y `inbox/ingest` llaman servicios de atribución; `stage-history` reporta cambios a CAPI. Al retirar atribución, quitar esos side effects sin cambiar el write atomico lead-stage-event y sin romper el procesamiento durable del webhook.
6. `dashboard/query.ts` tiene CTEs `attr`, `attr_conv`, `svc`, `capi_fail` y JSON `ads`, `margin`, `health.errors24h.capi`; `dashboard/errors.ts` consulta conversionEvent. Remover la CTE/keys junto con esos módulos, conservando health de automatizaciones, webhooks y mensajes.
7. `server/catalog/costs.ts` mezcla `product_cost_line` y consulta `service_cost` como “flatCostHint”; quitar la receta completa del catálogo requiere eliminar su API/UI, quitar costSummary del `/api/catalog`, y conservar listado, stock, fotos e inventario. `metrics/catalog.ts` también cataloga métricas de marketing.
8. El MCP `get_commercial_metrics` serializa directamente todo el retorno de `queryCommercial`; al simplificar esa función su herramienta quedará alineada al funnel sin un contrato adicional.
9. `acquisitionChannel`/`contact.acquisitionChannelId` es catálogo CRM que sobrevive; `attributionEvent` no es requisito para consultar conversiones de etapa y sale con attribution.
10. Google/Meta marketing settings son proporcionadas por `MarketingClient`; dejar la página con una pantalla vacía no es válido. La solución elimina/redirect la página y sus entradas, y restringe el route genérico a los conectores no retirados.

## Seguridad y datos

- No se retiran `contact`, `lead`, `lead_stage_event`, `quote`, `payment`, `expense`, `acquisition_channel`, `catalog_product`, `product_image` ni inventario/sucursales.
- `integration` es genérica para canales/automatizaciones; las filas legacy google_ads/meta_ads/ga4 se dejan cifradas e inertes en vez de borrarlas automáticamente.
- `ads`/CAPI no escribe a WhatsApp; los flujos de delivery, identity, firma Zernio/WhatsApp y sandbox `is_test` quedan fuera de estos retiros.
- DDL nuevo usa `DROP TABLE IF EXISTS`, hijo antes de padre, y solo después de quitar todos los consumidores runtime. Sin actualizar SQL anteriores.

## Bloqueo de Drizzle

Se ejecutó `pnpm db:generate`: primero marcó `0004_snapshot.json` malformed por seis propiedades `null` (objeto opcional). Al corregir solo esos campos y reintentar, el generador llegó a un prompt de rename/create para `acquisition_channel`, aunque las migraciones posteriores ya crean esa tabla y el journal no tiene snapshots correspondientes a la mayoría de migraciones. No se seleccionó ninguna opción. `pnpm db:migrate` y `pnpm db:guard` funcionan. Para el retiro, el plan prevé SQL manual auditado, inspecionar FK reales, aplicar a la BD local y ejecutar guard; se debe reconciliar el baseline de snapshots antes de futuras generaciones automáticas.

## Decisiones cerradas

- conservar funnel y CRM dashboard general;
- ocultar GA4;
- retirar Ads/CAPI/experimentos y campañas/Marketplace/service-costs legacy;
- conservar catálogo y fotos, quitando el feature de recetas de costo (las fotos/inventario de catálogo permanecen);
- migración de DB debe ser nueva, append-only.
