-- Datos de la operación y la firma que el contrato toma del cliente al seleccionarlo.
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "contract_data" jsonb;
