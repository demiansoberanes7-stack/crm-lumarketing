-- «Guardar borrador» en Inventario: una base creada desde cero rechazaba el estado «borrador».
ALTER TABLE "catalog_product" DROP CONSTRAINT IF EXISTS "catalog_product_estado_check";
--> statement-breakpoint
ALTER TABLE "catalog_product"
  ADD CONSTRAINT "catalog_product_estado_check"
  CHECK ("estado" IN ('disponible', 'reservado', 'vendido', 'rentado', 'retirado', 'borrador'));
