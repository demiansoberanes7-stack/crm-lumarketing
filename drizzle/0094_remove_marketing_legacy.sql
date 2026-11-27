-- 0094 — Retiro del marketing/atribución heredados.
-- Las superficies de aplicación y sus escritores/lectores se retiraron antes.
-- Preflight en PostgreSQL 16 (lumark): las únicas referencias entre estas
-- tablas son las siguientes; se eliminan dependientes antes de sus padres.
-- Se conservan acquisition_channel, integration, marketplace_credentials y
-- las campañas de correo individual/masivo: no pertenecen a este retiro.
DROP TABLE IF EXISTS "experiment_observation";
DROP TABLE IF EXISTS "experiment_variant";
DROP TABLE IF EXISTS "experiment";
DROP TABLE IF EXISTS "conversion_event";
DROP TABLE IF EXISTS "attribution_event";
DROP TABLE IF EXISTS "ad_creative";
DROP TABLE IF EXISTS "ad_set";
DROP TABLE IF EXISTS "campaign_insight";
DROP TABLE IF EXISTS "ad_attribution";
DROP TABLE IF EXISTS "capi_settings";
DROP TABLE IF EXISTS "offer";
DROP TABLE IF EXISTS "campaign";
DROP TABLE IF EXISTS "marketplace_order";
DROP TABLE IF EXISTS "service_cost";
DROP TABLE IF EXISTS "product_cost_line";
