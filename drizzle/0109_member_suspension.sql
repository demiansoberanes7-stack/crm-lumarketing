-- 0109 — Suspensión de membresías por organización.
-- Aditiva: todas las membresías existentes permanecen activas.

ALTER TABLE "member"
  ADD COLUMN IF NOT EXISTS "suspended_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "suspended_by_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "suspension_reason" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "member_suspended_at_idx"
  ON "member" ("suspended_at");
