-- Tipo de contacto (etiqueta que el negocio renombra), separado de si ya es cliente (customer_since).
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "contact_type" varchar(20) DEFAULT 'prospecto' NOT NULL;
--> statement-breakpoint
-- Conserva la etiqueta que cada quien mostraba: la de su pipeline y, sin oportunidad en uno de sistema, la anterior.
UPDATE "contact" c SET "contact_type" = 'cliente'
WHERE EXISTS (
  SELECT 1 FROM "lead" l JOIN "pipeline_stage" s ON s."id" = l."stage_id" AND s."organization_id" = l."organization_id"
  WHERE l."contact_id" = c."id" AND l."organization_id" = c."organization_id"
    AND l."archived_at" IS NULL AND l."is_primary" AND s."pipeline" = 'clientes'
) OR (c."customer_since" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "lead" l JOIN "pipeline_stage" s ON s."id" = l."stage_id" AND s."organization_id" = l."organization_id"
  WHERE l."contact_id" = c."id" AND l."organization_id" = c."organization_id"
    AND l."archived_at" IS NULL AND l."is_primary" AND s."pipeline" = 'prospectos'
));
