-- Liga del avance para el cliente y las notas que deja ahí. Solo agrega.
CREATE TABLE IF NOT EXISTS "project_share" (
  "project_id" varchar(255) PRIMARY KEY NOT NULL REFERENCES "project"("id") ON DELETE cascade,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "active" boolean DEFAULT true NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "show_tasks" boolean DEFAULT false NOT NULL,
  "created_by" varchar(255),
  "updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_client_note" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "project_id" varchar(255) NOT NULL REFERENCES "project"("id") ON DELETE cascade,
  "name" varchar(120) NOT NULL,
  "body" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_client_note_project_idx" ON "project_client_note" ("project_id","created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_client_note_org_idx" ON "project_client_note" ("organization_id","created_at");
