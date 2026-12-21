ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS visit_address varchar(255);
--> statement-breakpoint
ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '{}'::jsonb;
