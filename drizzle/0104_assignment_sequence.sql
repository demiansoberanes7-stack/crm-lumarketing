-- El propietario actual se decide por orden de asignación, no por un nanoId.
-- Una secuencia de PostgreSQL sigue siendo monotónica aunque dos eventos nazcan
-- en el mismo instante o se confirmen en un orden distinto.
CREATE SEQUENCE IF NOT EXISTS "lead_asignacion_evento_seq";
--> statement-breakpoint
ALTER TABLE "lead_asignacion_evento"
  ADD COLUMN IF NOT EXISTS "sequence" bigint;
--> statement-breakpoint
WITH ranked AS (
  SELECT
    "id",
    row_number() OVER (ORDER BY "created_at", "id") AS "sequence"
  FROM "lead_asignacion_evento"
)
UPDATE "lead_asignacion_evento" AS event
SET "sequence" = ranked."sequence"
FROM ranked
WHERE event."id" = ranked."id";
--> statement-breakpoint
SELECT setval(
  'lead_asignacion_evento_seq',
  COALESCE((SELECT MAX("sequence") FROM "lead_asignacion_evento"), 0) + 1,
  false
);
--> statement-breakpoint
ALTER TABLE "lead_asignacion_evento"
  ALTER COLUMN "sequence" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "lead_asignacion_evento"
  ALTER COLUMN "sequence" SET DEFAULT nextval('lead_asignacion_evento_seq');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_asignacion_org_lead_sequence_idx"
  ON "lead_asignacion_evento" ("organization_id", "lead_id", "sequence" DESC, "id" DESC);
