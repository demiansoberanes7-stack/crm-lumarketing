-- ADS: además de publicaciones, reels e historias. Solo agrega dos columnas a `social_post`.
ALTER TABLE "social_post" ADD COLUMN IF NOT EXISTS "kind" varchar(10) DEFAULT 'post' NOT NULL;--> statement-breakpoint
ALTER TABLE "social_post" ADD COLUMN IF NOT EXISTS "video" varchar(80);--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'social_post_kind_check' AND conrelid = 'social_post'::regclass) THEN
    ALTER TABLE "social_post" ADD CONSTRAINT "social_post_kind_check" CHECK ("kind" in ('post', 'reel', 'story'));
  END IF;
END $$;
