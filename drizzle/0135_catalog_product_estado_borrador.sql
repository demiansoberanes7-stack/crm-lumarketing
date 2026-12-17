-- R-12 / D-05: el catálogo canónico de estados incluye `borrador`, pero la
-- restricción creada en 0093 no lo aceptaba. Se recrea la restricción con la
-- lista completa, sin tocar filas existentes ni cambiar `available`.
ALTER TABLE "catalog_product" DROP CONSTRAINT IF EXISTS "catalog_product_estado_check";
--> statement-breakpoint
ALTER TABLE "catalog_product"
  ADD CONSTRAINT "catalog_product_estado_check"
  CHECK ("estado" IN ('disponible', 'reservado', 'vendido', 'rentado', 'retirado', 'borrador'));
