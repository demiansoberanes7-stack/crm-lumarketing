-- 0105 — Honorario comercial editable por cliente.
ALTER TABLE "contact"
  ADD COLUMN IF NOT EXISTS "commission_rate_bps" integer;
