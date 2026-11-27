-- 0097 — Historial de asignaciones de asesores por inmueble.
CREATE TABLE IF NOT EXISTS "property_assignment" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "assigned_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "assigned_user_name" varchar(255) NOT NULL,
  "assigned_by_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "assigned_at" timestamp NOT NULL DEFAULT now(),
  "ended_at" timestamp,
  "ended_by_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "end_reason" varchar(500),
  CONSTRAINT "property_assignment_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "property_assignment_end_check" CHECK ("ended_at" IS NULL OR "ended_at" >= "assigned_at")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_assignment_org_property_time_idx"
  ON "property_assignment" ("organization_id", "property_id", "assigned_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_assignment_org_user_end_idx"
  ON "property_assignment" ("organization_id", "assigned_user_id", "ended_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_assignment_active_user_uq"
  ON "property_assignment" ("organization_id", "property_id", "assigned_user_id")
  WHERE "ended_at" IS NULL AND "assigned_user_id" IS NOT NULL;
