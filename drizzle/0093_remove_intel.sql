-- 0093 — Retiro de Inteligencia de mercado.
-- El código, las rutas y sus consumidores se eliminaron antes de esta migración.
-- Las tablas son exclusivas de intel; eliminar hijos antes del catálogo padre.
DROP TABLE IF EXISTS "intel_job";
DROP TABLE IF EXISTS "intel_gt_trending";
DROP TABLE IF EXISTS "intel_gt_related";
DROP TABLE IF EXISTS "intel_gt_region";
DROP TABLE IF EXISTS "intel_gt_snapshot";
DROP TABLE IF EXISTS "intel_geo_snapshot";
DROP TABLE IF EXISTS "intel_video";
DROP TABLE IF EXISTS "intel_snapshot";
DROP TABLE IF EXISTS "intel_search_log";
DROP TABLE IF EXISTS "intel_term";
DROP TABLE IF EXISTS "intel_credentials";
