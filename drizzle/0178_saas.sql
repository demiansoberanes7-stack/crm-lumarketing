-- Panel SaaS: planes, suscripción de cada negocio y pagos registrados a mano.
CREATE TABLE IF NOT EXISTS "saas_plan" (
  "id" varchar(255) PRIMARY KEY,
  "name" varchar(80) NOT NULL,
  "description" varchar(300),
  "price_cents" bigint DEFAULT 0 NOT NULL,
  "currency" varchar(3) DEFAULT 'MXN' NOT NULL,
  "period" varchar(8) DEFAULT 'mes' NOT NULL,
  "trial_days" integer DEFAULT 0 NOT NULL,
  "max_users" integer,
  "max_contacts" integer,
  "max_properties" integer,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "saas_subscription" (
  "organization_id" varchar(255) PRIMARY KEY REFERENCES "organization"("id") ON DELETE cascade,
  "plan_id" varchar(255) NOT NULL REFERENCES "saas_plan"("id") ON DELETE restrict,
  "status" varchar(16) DEFAULT 'activo' NOT NULL,
  "price_cents" bigint DEFAULT 0 NOT NULL,
  "currency" varchar(3) DEFAULT 'MXN' NOT NULL,
  "period" varchar(8) DEFAULT 'mes' NOT NULL,
  "trial_ends_on" date,
  "paid_until" date,
  "suspended_at" timestamp,
  "notes" varchar(1000),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "saas_subscription_status_idx" ON "saas_subscription" ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "saas_subscription_plan_idx" ON "saas_subscription" ("plan_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "saas_payment" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) REFERENCES "organization"("id") ON DELETE set null,
  "organization_name" varchar(255) NOT NULL,
  "plan_name" varchar(80) NOT NULL,
  "request_id" varchar(64) NOT NULL,
  "amount_cents" bigint NOT NULL,
  "currency" varchar(3) NOT NULL,
  "method" varchar(20) NOT NULL,
  "paid_on" date NOT NULL,
  "covers_until" date NOT NULL,
  "previous_status" varchar(16) NOT NULL,
  "previous_paid_until" date,
  "notes" varchar(300),
  "recorded_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "voided_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "saas_payment_request_uq" ON "saas_payment" ("request_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "saas_payment_org_idx" ON "saas_payment" ("organization_id", "created_at");
