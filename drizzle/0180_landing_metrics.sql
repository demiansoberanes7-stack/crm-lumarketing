CREATE TABLE IF NOT EXISTS "landing_advisor" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "code" varchar(16) NOT NULL,
  "whatsapp" varchar(20) DEFAULT '' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id", "user_id")
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "landing_advisor_code_uq" ON "landing_advisor" ("organization_id", "code");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "landing_stat" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "day" date NOT NULL,
  "advisor_id" varchar(255) DEFAULT '' NOT NULL,
  "product_id" varchar(255) DEFAULT '' NOT NULL,
  "views" integer DEFAULT 0 NOT NULL,
  "visitors" integer DEFAULT 0 NOT NULL,
  "whatsapp_clicks" integer DEFAULT 0 NOT NULL,
  "read_seconds" integer DEFAULT 0 NOT NULL,
  PRIMARY KEY ("organization_id", "day", "advisor_id", "product_id")
);
