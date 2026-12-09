-- 0107 — Datos civiles y fiscales del cliente para plantillas de contratos.
ALTER TABLE "contact"
  ADD COLUMN IF NOT EXISTS "rfc" varchar(20),
  ADD COLUMN IF NOT EXISTS "address" text,
  ADD COLUMN IF NOT EXISTS "birth_date" varchar(20),
  ADD COLUMN IF NOT EXISTS "birth_place" varchar(120),
  ADD COLUMN IF NOT EXISTS "occupation" varchar(120),
  ADD COLUMN IF NOT EXISTS "marital_status" varchar(30);
