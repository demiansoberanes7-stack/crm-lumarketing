-- 0099 — Titulares/cotitulares y bitácora de accesos fiscales.
CREATE UNIQUE INDEX IF NOT EXISTS "contact_org_id_uq"
  ON "contact" ("organization_id", "id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parte_inmobiliaria" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "contact_id" varchar(255),
  "kind" varchar(20) NOT NULL DEFAULT 'fisica',
  "name" varchar(255) NOT NULL,
  "normalized_name" varchar(255) NOT NULL,
  "rfc_cipher" text,
  "rfc_iv" varchar(64),
  "rfc_tag" varchar(64),
  "curp_cipher" text,
  "curp_iv" varchar(64),
  "curp_tag" varchar(64),
  "notes" text,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "parte_inmobiliaria_org_contact_fk" FOREIGN KEY ("organization_id", "contact_id") REFERENCES "contact"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "parte_inmobiliaria_kind_check" CHECK ("kind" IN ('fisica', 'moral')),
  CONSTRAINT "parte_inmobiliaria_rfc_check" CHECK (("rfc_cipher" is null AND "rfc_iv" is null AND "rfc_tag" is null) OR ("rfc_cipher" is not null AND "rfc_iv" is not null AND "rfc_tag" is not null)),
  CONSTRAINT "parte_inmobiliaria_curp_check" CHECK (("curp_cipher" is null AND "curp_iv" is null AND "curp_tag" is null) OR ("curp_cipher" is not null AND "curp_iv" is not null AND "curp_tag" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "parte_inmobiliaria_org_id_uq"
  ON "parte_inmobiliaria" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "parte_inmobiliaria_org_contact_uq"
  ON "parte_inmobiliaria" ("organization_id", "contact_id")
  WHERE "contact_id" is not null;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parte_inmobiliaria_org_normalized_name_idx"
  ON "parte_inmobiliaria" ("organization_id", "normalized_name");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "propiedad_titular" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "parte_id" varchar(255) NOT NULL,
  "ownership_percent" numeric(5,2),
  "valid_from" timestamp,
  "valid_to" timestamp,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "propiedad_titular_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "propiedad_titular_org_parte_fk" FOREIGN KEY ("organization_id", "parte_id") REFERENCES "parte_inmobiliaria"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "propiedad_titular_percent_check" CHECK ("ownership_percent" is null OR ("ownership_percent" >= 0 AND "ownership_percent" <= 100)),
  CONSTRAINT "propiedad_titular_validity_check" CHECK ("valid_to" is null OR "valid_from" is null OR "valid_to" >= "valid_from")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "propiedad_titular_org_property_parte_uq"
  ON "propiedad_titular" ("organization_id", "property_id", "parte_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "propiedad_titular_org_property_valid_idx"
  ON "propiedad_titular" ("organization_id", "property_id", "valid_from");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "propiedad_titular_org_parte_valid_idx"
  ON "propiedad_titular" ("organization_id", "parte_id", "valid_from");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "acceso_bitacora" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "actor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "resource_type" varchar(50) NOT NULL,
  "resource_id" varchar(255) NOT NULL,
  "action" varchar(50) NOT NULL,
  "result" varchar(20) NOT NULL DEFAULT 'permitido',
  "reason" varchar(500),
  "occurred_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "acceso_bitacora_result_check" CHECK ("result" IN ('permitido', 'denegado'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "acceso_bitacora_org_resource_time_idx"
  ON "acceso_bitacora" ("organization_id", "resource_type", "resource_id", "occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "acceso_bitacora_org_actor_time_idx"
  ON "acceso_bitacora" ("organization_id", "actor_user_id", "occurred_at");
