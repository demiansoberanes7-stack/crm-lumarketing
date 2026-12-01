CREATE TABLE IF NOT EXISTS expediente_folder (
  id varchar(255) PRIMARY KEY NOT NULL,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  scope varchar(20) NOT NULL,
  owner_id varchar(255) NOT NULL,
  name varchar(80) NOT NULL,
  path varchar(500) NOT NULL,
  parent_path varchar(500),
  created_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

ALTER TABLE expediente_documento ALTER COLUMN folder TYPE varchar(500);

CREATE UNIQUE INDEX IF NOT EXISTS expediente_folder_path_uq
  ON expediente_folder (organization_id, scope, owner_id, path);

CREATE INDEX IF NOT EXISTS expediente_folder_owner_idx
  ON expediente_folder (organization_id, scope, owner_id);
