-- Vincula propiedades y productos del catálogo a un proveedor del negocio.

ALTER TABLE catalog_product ADD COLUMN IF NOT EXISTS supplier_id varchar(255);
CREATE INDEX IF NOT EXISTS catalog_product_org_supplier_idx
  ON catalog_product (organization_id, supplier_id);
