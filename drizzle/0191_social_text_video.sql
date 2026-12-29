-- Módulo ADS: texto propio para Instagram y video. Solo agrega dos columnas vacías.
ALTER TABLE "social_post" ADD COLUMN IF NOT EXISTS "instagram_body" text;--> statement-breakpoint
ALTER TABLE "social_post" ADD COLUMN IF NOT EXISTS "video" varchar(80);
