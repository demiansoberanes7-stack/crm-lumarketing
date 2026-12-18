ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS website_origin varchar(255);
ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS web_link_token_hash varchar(64);
ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS web_link_token_prefix varchar(16);
CREATE UNIQUE INDEX IF NOT EXISTS advisor_portal_web_link_token_hash_uq
  ON advisor_portal (web_link_token_hash);
