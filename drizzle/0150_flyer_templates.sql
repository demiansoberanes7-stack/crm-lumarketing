-- Volantes: plantillas del negocio, el volante guardado de cada propiedad y las hojas de diseño libre.
CREATE TABLE IF NOT EXISTS "flyer_template" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"name" varchar(60) NOT NULL,
	"style" jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flyer_template_org_idx" ON "flyer_template" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "flyer_template_default_uq" ON "flyer_template" USING btree ("organization_id") WHERE "flyer_template"."is_default";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "product_flyer" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"product_id" varchar(255) NOT NULL REFERENCES "catalog_product"("id") ON DELETE cascade,
	"template_id" varchar(255) REFERENCES "flyer_template"("id") ON DELETE set null,
	"edits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "product_flyer_org_product_uq" ON "product_flyer" USING btree ("organization_id","product_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "free_flyer" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"name" varchar(80) NOT NULL,
	"designs" jsonb NOT NULL,
	"created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "free_flyer_org_idx" ON "free_flyer" USING btree ("organization_id","updated_at");
