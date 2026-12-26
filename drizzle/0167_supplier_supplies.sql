-- Un proveedor también puede vender insumos, con su unidad. Solo agrega columnas.
-- `material_id` no lleva llave foránea: la tabla de insumos nació fuera de las
-- migraciones en algunas instalaciones, y un insumo borrado no debe tocar al proveedor.
ALTER TABLE "supplier_service" ADD COLUMN IF NOT EXISTS "kind" varchar(16) DEFAULT 'servicio' NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_service" ADD COLUMN IF NOT EXISTS "unit" varchar(16);--> statement-breakpoint
ALTER TABLE "supplier_service" ADD COLUMN IF NOT EXISTS "material_id" varchar(255);
