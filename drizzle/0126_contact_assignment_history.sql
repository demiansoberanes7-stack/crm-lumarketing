ALTER TABLE contact
  ADD COLUMN IF NOT EXISTS created_by varchar(255)
    REFERENCES "user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at timestamp;

UPDATE contact
SET assigned_at = created_at
WHERE assigned_user_id IS NOT NULL
  AND assigned_at IS NULL;

CREATE TABLE IF NOT EXISTS contact_assignment_history (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  contact_id varchar(255) NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  previous_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  assigned_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  changed_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  reason varchar(40) NOT NULL DEFAULT 'manual',
  changed_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_assignment_history_org_contact_idx
  ON contact_assignment_history (organization_id, contact_id, changed_at);
CREATE INDEX IF NOT EXISTS contact_assignment_history_org_assigned_idx
  ON contact_assignment_history (organization_id, assigned_user_id, changed_at);
