-- Enlaces cortos del catálogo: dominio/nombre. Solo agrega.
CREATE TABLE IF NOT EXISTS "short_link" (
	"slug" varchar(80) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL,
	"kind" varchar(10) NOT NULL,
	"target_id" varchar(255) DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "short_link_kind_check" CHECK ("kind" in ('catalogo', 'ficha')),
	CONSTRAINT "short_link_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "short_link_target_uq" ON "short_link" ("organization_id", "kind", "target_id");
--> statement-breakpoint
-- Un instructivo con elaboraciones se quita de la lista sin perder ese historial.
ALTER TABLE "modulo_insumos_instructive" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp;
