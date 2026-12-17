-- 0136 — Campos del formulario de la landing (Portafolio Propiedades).
ALTER TABLE "contact"
  ADD COLUMN IF NOT EXISTS "email" varchar(255),
  ADD COLUMN IF NOT EXISTS "creditType" varchar(50),
  ADD COLUMN IF NOT EXISTS "budget" varchar(255),
  ADD COLUMN IF NOT EXISTS "zoneOfInterest" varchar(255);
