-- 0102 — Etiquetas, Rentas/Cobranza, Expedientes privados, Visitas inmobiliarias y Eventos de Ficha PDF.

CREATE TABLE IF NOT EXISTS "property_tag" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "name" varchar(80) NOT NULL,
  "kind" varchar(20) NOT NULL DEFAULT 'comercial',
  "color" varchar(30) NOT NULL DEFAULT 'slate',
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "property_tag_kind_check" CHECK ("kind" IN ('comercial', 'interna'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_tag_org_id_uq" ON "property_tag" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_tag_org_name_uq" ON "property_tag" ("organization_id", "name");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "property_tag_assignment" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "tag_id" varchar(255) NOT NULL,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "property_tag_assignment_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "property_tag_assignment_org_tag_fk" FOREIGN KEY ("organization_id", "tag_id") REFERENCES "property_tag"("organization_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_tag_assignment_org_prop_tag_uq" ON "property_tag_assignment" ("organization_id", "property_id", "tag_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "rental_contract" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "listing_id" varchar(255),
  "tenant_contact_id" varchar(255),
  "tenant_name" varchar(255) NOT NULL,
  "tenant_phone" varchar(50),
  "tenant_email" varchar(255),
  "advisor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "monthly_rent_cents" bigint NOT NULL,
  "deposit_cents" bigint NOT NULL DEFAULT 0,
  "currency" varchar(3) NOT NULL DEFAULT 'MXN',
  "payment_day" integer NOT NULL DEFAULT 1,
  "start_date" timestamp NOT NULL,
  "end_date" timestamp NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'vigente',
  "notes" text,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "rental_contract_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "rental_contract_org_listing_fk" FOREIGN KEY ("organization_id", "listing_id") REFERENCES "property_listing"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "rental_contract_org_contact_fk" FOREIGN KEY ("organization_id", "tenant_contact_id") REFERENCES "contact"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "rental_contract_rent_check" CHECK ("monthly_rent_cents" >= 0),
  CONSTRAINT "rental_contract_deposit_check" CHECK ("deposit_cents" >= 0),
  CONSTRAINT "rental_contract_currency_check" CHECK ("currency" IN ('MXN', 'USD')),
  CONSTRAINT "rental_contract_payment_day_check" CHECK ("payment_day" BETWEEN 1 AND 31),
  CONSTRAINT "rental_contract_dates_check" CHECK ("end_date" >= "start_date"),
  CONSTRAINT "rental_contract_status_check" CHECK ("status" IN ('borrador', 'vigente', 'por_vencer', 'vencido', 'renovado', 'terminado'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_contract_org_id_uq" ON "rental_contract" ("organization_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_contract_org_status_idx" ON "rental_contract" ("organization_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_contract_org_advisor_idx" ON "rental_contract" ("organization_id", "advisor_user_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "rental_charge" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "contract_id" varchar(255) NOT NULL,
  "period_key" varchar(40) NOT NULL,
  "kind" varchar(20) NOT NULL DEFAULT 'mensual',
  "idempotency_key" varchar(255) NOT NULL,
  "amount_cents" bigint NOT NULL,
  "currency" varchar(3) NOT NULL DEFAULT 'MXN',
  "due_date" timestamp NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'pendiente',
  "proration_days" integer,
  "proration_total_days" integer,
  "base_monthly_cents" bigint,
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "rental_charge_org_contract_fk" FOREIGN KEY ("organization_id", "contract_id") REFERENCES "rental_contract"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "rental_charge_kind_check" CHECK ("kind" IN ('mensual', 'ajuste')),
  CONSTRAINT "rental_charge_currency_check" CHECK ("currency" IN ('MXN', 'USD')),
  CONSTRAINT "rental_charge_status_check" CHECK ("status" IN ('pendiente', 'pagado', 'atrasado'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_charge_org_id_uq" ON "rental_charge" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_charge_org_contract_idem_uq" ON "rental_charge" ("organization_id", "contract_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_charge_org_status_due_idx" ON "rental_charge" ("organization_id", "status", "due_date");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "rental_payment" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "charge_id" varchar(255) NOT NULL,
  "contract_id" varchar(255) NOT NULL,
  "amount_cents" bigint NOT NULL,
  "currency" varchar(3) NOT NULL DEFAULT 'MXN',
  "method" varchar(30) NOT NULL DEFAULT 'spei',
  "reference" varchar(255),
  "paid_at" timestamp NOT NULL DEFAULT now(),
  "recorded_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "rental_payment_org_charge_fk" FOREIGN KEY ("organization_id", "charge_id") REFERENCES "rental_charge"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "rental_payment_org_contract_fk" FOREIGN KEY ("organization_id", "contract_id") REFERENCES "rental_contract"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "rental_payment_amount_check" CHECK ("amount_cents" > 0),
  CONSTRAINT "rental_payment_currency_check" CHECK ("currency" IN ('MXN', 'USD'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_payment_org_contract_idx" ON "rental_payment" ("organization_id", "contract_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "expediente" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "scope" varchar(20) NOT NULL DEFAULT 'propiedad',
  "title" varchar(255) NOT NULL,
  "property_id" varchar(255),
  "contract_id" varchar(255),
  "contact_id" varchar(255),
  "advisor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "status" varchar(20) NOT NULL DEFAULT 'abierto',
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "expediente_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "expediente_org_contract_fk" FOREIGN KEY ("organization_id", "contract_id") REFERENCES "rental_contract"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "expediente_org_contact_fk" FOREIGN KEY ("organization_id", "contact_id") REFERENCES "contact"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "expediente_scope_check" CHECK ("scope" IN ('propiedad', 'cliente', 'contrato')),
  CONSTRAINT "expediente_status_check" CHECK ("status" IN ('abierto', 'completo', 'cerrado'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "expediente_org_id_uq" ON "expediente" ("organization_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expediente_org_advisor_idx" ON "expediente" ("organization_id", "advisor_user_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "expediente_documento" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "expediente_id" varchar(255) NOT NULL,
  "name" varchar(255) NOT NULL,
  "category" varchar(30) NOT NULL DEFAULT 'adicional',
  "status" varchar(20) NOT NULL DEFAULT 'pendiente',
  "storage_key" varchar(500) NOT NULL,
  "mime_type" varchar(120) NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "uploaded_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "reviewed_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "reviewed_at" timestamp,
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "expediente_doc_org_exp_fk" FOREIGN KEY ("organization_id", "expediente_id") REFERENCES "expediente"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "expediente_doc_category_check" CHECK ("category" IN ('contrato', 'identificacion', 'comprobante', 'escritura', 'adicional')),
  CONSTRAINT "expediente_doc_status_check" CHECK ("status" IN ('pendiente', 'en_revision', 'aprobado', 'rechazado')),
  CONSTRAINT "expediente_doc_size_check" CHECK ("size_bytes" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "expediente_doc_org_id_uq" ON "expediente_documento" ("organization_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expediente_doc_org_exp_idx" ON "expediente_documento" ("organization_id", "expediente_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "visita_inmobiliaria" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "listing_id" varchar(255),
  "lead_id" varchar(255) REFERENCES "lead"("id") ON DELETE SET NULL,
  "contact_id" varchar(255),
  "advisor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "booking_id" varchar(255) REFERENCES "booking"("id") ON DELETE SET NULL,
  "kind" varchar(30) NOT NULL DEFAULT 'visita',
  "status" varchar(30) NOT NULL DEFAULT 'pendiente',
  "scheduled_at" timestamp NOT NULL,
  "duration_minutes" integer NOT NULL DEFAULT 60,
  "notes" text,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "visita_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "visita_org_listing_fk" FOREIGN KEY ("organization_id", "listing_id") REFERENCES "property_listing"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "visita_org_contact_fk" FOREIGN KEY ("organization_id", "contact_id") REFERENCES "contact"("organization_id", "id") ON DELETE SET NULL,
  CONSTRAINT "visita_kind_check" CHECK ("kind" IN ('visita', 'segunda_visita', 'recorrido_virtual', 'casa_abierta')),
  CONSTRAINT "visita_status_check" CHECK ("status" IN ('pendiente', 'aprobada', 'tentativa', 'en_curso', 'retrasada', 'completada', 'cancelada', 'reprogramada', 'no_se_presento', 'rechazada')),
  CONSTRAINT "visita_duration_check" CHECK ("duration_minutes" BETWEEN 15 AND 480)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "visita_org_id_uq" ON "visita_inmobiliaria" ("organization_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "visita_org_sched_idx" ON "visita_inmobiliaria" ("organization_id", "scheduled_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "visita_org_advisor_idx" ON "visita_inmobiliaria" ("organization_id", "advisor_user_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "visita_inmobiliaria_evento" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "visita_id" varchar(255) NOT NULL,
  "from_status" varchar(30),
  "to_status" varchar(30) NOT NULL,
  "actor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "reason" varchar(500),
  "scheduled_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "visita_evento_org_visita_fk" FOREIGN KEY ("organization_id", "visita_id") REFERENCES "visita_inmobiliaria"("organization_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "visita_evento_org_visita_idx" ON "visita_inmobiliaria_evento" ("organization_id", "visita_id", "created_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "ficha_pdf_evento" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "actor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "action" varchar(20) NOT NULL DEFAULT 'descargada',
  "recipient" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "ficha_pdf_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "ficha_pdf_action_check" CHECK ("action" IN ('descargada', 'enviada'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ficha_pdf_org_time_idx" ON "ficha_pdf_evento" ("organization_id", "created_at");
