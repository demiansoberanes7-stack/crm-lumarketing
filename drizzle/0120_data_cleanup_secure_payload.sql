ALTER TABLE "data_cleanup_backup"
  ADD COLUMN IF NOT EXISTS "records_ciphertext" text,
  ADD COLUMN IF NOT EXISTS "records_iv" varchar(32),
  ADD COLUMN IF NOT EXISTS "records_tag" varchar(32),
  ADD COLUMN IF NOT EXISTS "files_ciphertext" text,
  ADD COLUMN IF NOT EXISTS "files_iv" varchar(32),
  ADD COLUMN IF NOT EXISTS "files_tag" varchar(32),
  ADD COLUMN IF NOT EXISTS "files_manifest" jsonb NOT NULL DEFAULT '[]'::jsonb;
