CREATE TABLE IF NOT EXISTS contact_note_attachment (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  contact_id varchar(255) NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  note_id varchar(255) NOT NULL REFERENCES contact_note(id) ON DELETE CASCADE,
  storage_path varchar(512) NOT NULL,
  mime_type varchar(40) NOT NULL,
  bytes integer NOT NULL CHECK (bytes > 0 AND bytes <= 5242880),
  uploaded_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_note_attachment_org_note_idx
  ON contact_note_attachment (organization_id, note_id);
CREATE INDEX IF NOT EXISTS contact_note_attachment_org_contact_idx
  ON contact_note_attachment (organization_id, contact_id);
