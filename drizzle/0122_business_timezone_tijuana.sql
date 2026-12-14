ALTER TABLE "calendar_settings"
  ALTER COLUMN "timezone" SET DEFAULT 'America/Tijuana';

-- Move existing business-level rows that still hold the application default.
-- Per-user calendar overrides are deliberately preserved.
UPDATE "calendar_settings"
SET "timezone" = 'America/Tijuana', "updated_at" = now()
WHERE "user_id" IS NULL AND "timezone" = 'America/Mexico_City';

ALTER TABLE "caltodo_settings"
  ALTER COLUMN "timezone" SET DEFAULT 'America/Tijuana';

UPDATE "caltodo_settings"
SET "timezone" = 'America/Tijuana'
WHERE "timezone" = 'America/Mexico_City';
