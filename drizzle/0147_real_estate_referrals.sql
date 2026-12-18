ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "referred_by_contact_id" varchar(255);
CREATE INDEX IF NOT EXISTS "contact_org_referred_by_idx"
  ON "contact" ("organization_id", "referred_by_contact_id")
  WHERE "referred_by_contact_id" IS NOT NULL;
