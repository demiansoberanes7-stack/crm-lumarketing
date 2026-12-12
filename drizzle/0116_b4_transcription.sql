ALTER TABLE "media_asset" ADD COLUMN IF NOT EXISTS "transcript" text;
ALTER TABLE "media_asset" ADD COLUMN IF NOT EXISTS "transcription_status" varchar(20) DEFAULT 'not_requested' NOT NULL;
