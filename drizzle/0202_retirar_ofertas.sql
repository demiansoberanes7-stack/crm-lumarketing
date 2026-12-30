-- Retiro del módulo de ofertas (ARVEO, 2026-12-29). El código que usaba estas
-- tablas salió en la publicación anterior y sus registros quedaron en una copia
-- fuera de la base, con el SQL para recuperarlos. La tabla "offer" (descuentos de
-- marketing) es otra cosa y se conserva.
DELETE FROM "alert_rule" WHERE "event_type" = 'offer.created';--> statement-breakpoint
DROP INDEX IF EXISTS "closing_org_offer_uq";--> statement-breakpoint
ALTER TABLE "closing" DROP COLUMN IF EXISTS "offer_id";--> statement-breakpoint
DROP TABLE IF EXISTS "property_offer_event";--> statement-breakpoint
DROP TABLE IF EXISTS "property_offer";
