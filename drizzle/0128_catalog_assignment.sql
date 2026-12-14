ALTER TABLE catalog_product
  ADD COLUMN IF NOT EXISTS assigned_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at timestamp,
  ADD COLUMN IF NOT EXISTS created_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL;

UPDATE catalog_product
SET assigned_at = created_at
WHERE assigned_user_id IS NOT NULL
  AND assigned_at IS NULL;

CREATE INDEX IF NOT EXISTS catalog_product_org_assigned_idx
  ON catalog_product (organization_id, assigned_user_id);

CREATE TABLE IF NOT EXISTS catalog_assignment_history (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  product_id varchar(255) NOT NULL REFERENCES catalog_product(id) ON DELETE CASCADE,
  previous_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  assigned_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  changed_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  changed_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS catalog_assignment_history_org_product_idx
  ON catalog_assignment_history (organization_id, product_id, changed_at);
