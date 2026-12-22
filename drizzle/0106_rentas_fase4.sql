-- 0106 — Rentas y cobranza: instantes con zona, idempotencia, saldos,
-- créditos, depósitos reembolsables y bitácora contractual.
-- Aditivo: no borra contratos, cobros ni pagos existentes.

ALTER TABLE "rental_contract"
  ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(200),
  ADD COLUMN IF NOT EXISTS "renewed_from_contract_id" varchar(255),
  ADD COLUMN IF NOT EXISTS "terminated_on" timestamptz;
--> statement-breakpoint
UPDATE "rental_contract"
SET "idempotency_key" = 'legacy:' || "id"
WHERE "idempotency_key" IS NULL;
--> statement-breakpoint
ALTER TABLE "rental_contract"
  ALTER COLUMN "idempotency_key" SET NOT NULL,
  ALTER COLUMN "start_date" TYPE timestamptz USING "start_date" AT TIME ZONE 'UTC',
  ALTER COLUMN "end_date" TYPE timestamptz USING "end_date" AT TIME ZONE 'UTC';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_contract_org_idempotency_uq"
  ON "rental_contract" ("organization_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_contract_org_property_dates_idx"
  ON "rental_contract" ("organization_id", "property_id", "start_date", "end_date");
--> statement-breakpoint
ALTER TABLE "rental_contract"
  ADD CONSTRAINT "rental_contract_org_renewed_from_fk"
  FOREIGN KEY ("organization_id", "renewed_from_contract_id")
  REFERENCES "rental_contract"("organization_id", "id") ON DELETE SET NULL;

ALTER TABLE "rental_charge"
  ALTER COLUMN "due_date" TYPE timestamptz USING "due_date" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "rental_charge" DROP CONSTRAINT IF EXISTS "rental_charge_kind_check";
--> statement-breakpoint
ALTER TABLE "rental_charge"
  ADD CONSTRAINT "rental_charge_kind_check" CHECK ("kind" IN ('mensual', 'ajuste', 'deposito'));
--> statement-breakpoint
ALTER TABLE "rental_charge" DROP CONSTRAINT IF EXISTS "rental_charge_status_check";
--> statement-breakpoint
ALTER TABLE "rental_charge"
  ADD CONSTRAINT "rental_charge_status_check"
  CHECK ("status" IN ('pendiente', 'parcial', 'pagado', 'atrasado', 'credito', 'aplicado', 'cancelado', 'reembolsado'));
--> statement-breakpoint
ALTER TABLE "rental_charge"
  ADD CONSTRAINT "rental_charge_amount_check"
  CHECK (("kind" IN ('mensual', 'deposito') AND "amount_cents" > 0) OR ("kind" = 'ajuste' AND "amount_cents" <> 0)) NOT VALID;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_charge_org_contract_id_uq"
  ON "rental_charge" ("organization_id", "contract_id", "id");

ALTER TABLE "rental_payment"
  ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(200),
  ADD COLUMN IF NOT EXISTS "request_hash" varchar(64),
  ALTER COLUMN "paid_at" TYPE timestamptz USING "paid_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
UPDATE "rental_payment"
SET "idempotency_key" = 'legacy:' || "id",
    "request_hash" = repeat('0', 64)
WHERE "idempotency_key" IS NULL OR "request_hash" IS NULL;
--> statement-breakpoint
ALTER TABLE "rental_payment"
  ALTER COLUMN "idempotency_key" SET NOT NULL,
  ALTER COLUMN "request_hash" SET NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_payment_org_idempotency_uq"
  ON "rental_payment" ("organization_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_payment_org_charge_idx"
  ON "rental_payment" ("organization_id", "charge_id");

CREATE TABLE IF NOT EXISTS "rental_contract_event" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "contract_id" varchar(255) NOT NULL,
  "event_type" varchar(40) NOT NULL,
  "idempotency_key" varchar(200) NOT NULL,
  "actor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "effective_date" timestamptz,
  "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "rental_contract_event_org_contract_fk"
    FOREIGN KEY ("organization_id", "contract_id")
    REFERENCES "rental_contract"("organization_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_contract_event_org_id_uq"
  ON "rental_contract_event" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_contract_event_org_contract_idem_uq"
  ON "rental_contract_event" ("organization_id", "contract_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_contract_event_org_contract_time_idx"
  ON "rental_contract_event" ("organization_id", "contract_id", "created_at");

CREATE TABLE IF NOT EXISTS "rental_charge_application" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "contract_id" varchar(255) NOT NULL,
  "source_charge_id" varchar(255) NOT NULL,
  "target_charge_id" varchar(255) NOT NULL,
  "amount_cents" bigint NOT NULL,
  "currency" varchar(3) NOT NULL,
  "idempotency_key" varchar(200) NOT NULL,
  "applied_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "rental_charge_application_amount_check" CHECK ("amount_cents" > 0),
  CONSTRAINT "rental_charge_application_distinct_check" CHECK ("source_charge_id" <> "target_charge_id"),
  CONSTRAINT "rental_charge_application_currency_check" CHECK ("currency" IN ('MXN', 'USD')),
  CONSTRAINT "rental_charge_application_org_source_fk"
    FOREIGN KEY ("organization_id", "contract_id", "source_charge_id")
    REFERENCES "rental_charge"("organization_id", "contract_id", "id") ON DELETE CASCADE,
  CONSTRAINT "rental_charge_application_org_target_fk"
    FOREIGN KEY ("organization_id", "contract_id", "target_charge_id")
    REFERENCES "rental_charge"("organization_id", "contract_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_charge_application_org_id_uq"
  ON "rental_charge_application" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_charge_application_org_idem_uq"
  ON "rental_charge_application" ("organization_id", "idempotency_key");

CREATE TABLE IF NOT EXISTS "rental_refund" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "contract_id" varchar(255) NOT NULL,
  "charge_id" varchar(255) NOT NULL,
  "amount_cents" bigint NOT NULL,
  "currency" varchar(3) NOT NULL,
  "method" varchar(30) NOT NULL,
  "reference" varchar(255),
  "reason" varchar(500) NOT NULL,
  "idempotency_key" varchar(200) NOT NULL,
  "refunded_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "rental_refund_amount_check" CHECK ("amount_cents" > 0),
  CONSTRAINT "rental_refund_currency_check" CHECK ("currency" IN ('MXN', 'USD')),
  CONSTRAINT "rental_refund_org_charge_fk"
    FOREIGN KEY ("organization_id", "contract_id", "charge_id")
    REFERENCES "rental_charge"("organization_id", "contract_id", "id") ON DELETE CASCADE,
  CONSTRAINT "rental_refund_org_contract_fk"
    FOREIGN KEY ("organization_id", "contract_id")
    REFERENCES "rental_contract"("organization_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_refund_org_id_uq"
  ON "rental_refund" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rental_refund_org_idem_uq"
  ON "rental_refund" ("organization_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_refund_org_charge_idx"
  ON "rental_refund" ("organization_id", "charge_id");
