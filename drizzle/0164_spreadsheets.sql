-- Hojas de cálculo: archivos con varias hojas, privados o compartidos con el equipo.
CREATE TABLE IF NOT EXISTS "spreadsheet" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"name" varchar(80) NOT NULL,
	"content" jsonb NOT NULL,
	"visibility" varchar(20) DEFAULT 'private' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"updated_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "spreadsheet_visibility_check" CHECK ("visibility" IN ('private', 'team_view', 'team_edit'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "spreadsheet_org_idx" ON "spreadsheet" USING btree ("organization_id","updated_at");
