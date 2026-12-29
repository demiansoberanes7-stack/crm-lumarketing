-- Registro de archivos y de transferencias. Solo agrega dos tablas: ninguna fila
-- ni archivo existente cambia. Se llena con el recorrido de `src/server/files/registry.ts`.
CREATE TABLE IF NOT EXISTS "stored_file" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "storage_path" varchar(512) NOT NULL,
  "category" varchar(24) NOT NULL,
  "sha256" varchar(64),
  "mime_type" varchar(255),
  "bytes" bigint NOT NULL,
  "derived_bytes" bigint DEFAULT 0 NOT NULL,
  "width" integer,
  "height" integer,
  "owner_id" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "referenced" boolean DEFAULT true NOT NULL,
  "status" varchar(10) DEFAULT 'listo' NOT NULL,
  "inode" varchar(40),
  "modified_at" timestamp NOT NULL,
  "uploaded_at" timestamp NOT NULL,
  "indexed_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "stored_file_pk" PRIMARY KEY ("organization_id", "storage_path"),
  CONSTRAINT "stored_file_status_check" CHECK ("status" in ('listo', 'error'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stored_file_org_hash_idx" ON "stored_file" ("organization_id", "sha256");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "file_transfer_daily" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "day" date NOT NULL,
  "kind" varchar(12) NOT NULL,
  "requests" integer DEFAULT 0 NOT NULL,
  "bytes" bigint DEFAULT 0 NOT NULL,
  CONSTRAINT "file_transfer_daily_pk" PRIMARY KEY ("organization_id", "day", "kind"),
  CONSTRAINT "file_transfer_daily_kind_check" CHECK ("kind" in ('original', 'vista', 'miniatura', 'error'))
);--> statement-breakpoint
ALTER TABLE "stored_file" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "file_transfer_daily" ENABLE ROW LEVEL SECURITY;
