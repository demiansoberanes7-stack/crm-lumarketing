-- 0106 — Borradores de clientes para completar fichas posteriormente.
ALTER TABLE "contact"
  ADD COLUMN IF NOT EXISTS "is_draft" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_org_draft_idx"
  ON "contact" ("organization_id", "is_draft")
  WHERE "is_draft" = true;
