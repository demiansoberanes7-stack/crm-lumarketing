ALTER TABLE "contact"
  ADD COLUMN IF NOT EXISTS "assigned_user_id" varchar(255)
  REFERENCES "user"("id") ON DELETE SET NULL;

ALTER TABLE "expediente"
  ADD COLUMN IF NOT EXISTS "assigned_user_id" varchar(255)
  REFERENCES "user"("id") ON DELETE SET NULL;

ALTER TABLE "rental_contract"
  ADD COLUMN IF NOT EXISTS "assigned_user_id" varchar(255)
  REFERENCES "user"("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "contact_org_assigned_user_idx"
  ON "contact" ("organization_id", "assigned_user_id");
CREATE INDEX IF NOT EXISTS "expediente_org_assigned_user_idx"
  ON "expediente" ("organization_id", "assigned_user_id");
CREATE INDEX IF NOT EXISTS "rental_contract_org_assigned_user_idx"
  ON "rental_contract" ("organization_id", "assigned_user_id");

UPDATE "project" AS p
SET "assigned_user_id" = c."assigned_user_id"
FROM "contact" AS c
WHERE p."contact_id" = c."id"
  AND p."organization_id" = c."organization_id"
  AND p."assigned_user_id" IS NULL
  AND c."assigned_user_id" IS NOT NULL;

UPDATE "project_task" AS t
SET "assignee_id" = p."assigned_user_id"
FROM "project" AS p
WHERE t."project_id" = p."id"
  AND t."organization_id" = p."organization_id"
  AND t."assignee_id" IS NULL
  AND p."assigned_user_id" IS NOT NULL;

UPDATE "property_offer" AS o
SET "advisor_user_id" = c."assigned_user_id"
FROM "contact" AS c
WHERE o."contact_id" = c."id"
  AND o."organization_id" = c."organization_id"
  AND o."advisor_user_id" IS NULL
  AND c."assigned_user_id" IS NOT NULL;

UPDATE "rental_contract" AS r
SET "assigned_user_id" = c."assigned_user_id"
FROM "contact" AS c
WHERE r."contact_id" = c."id"
  AND r."organization_id" = c."organization_id"
  AND r."assigned_user_id" IS NULL
  AND c."assigned_user_id" IS NOT NULL;

UPDATE "service_order" AS s
SET "assigned_user_id" = p."assigned_user_id"
FROM "project" AS p
WHERE s."project_id" = p."id"
  AND s."organization_id" = p."organization_id"
  AND s."assigned_user_id" IS NULL
  AND p."assigned_user_id" IS NOT NULL;
