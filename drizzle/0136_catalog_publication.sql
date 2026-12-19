-- Catálogos de asesores: configuración versionable, bindings de embed,
-- temas de landing versionados, asignación y auditoría de publicación.

CREATE TABLE IF NOT EXISTS advisor_catalog_config (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id varchar(255) NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  advisor_slug varchar(80) NOT NULL,
  visibility_mode varchar(16) NOT NULL DEFAULT 'public',
  selection_mode varchar(16) NOT NULL DEFAULT 'all',
  included_property_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  excluded_property_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  featured_property_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  manual_order jsonb NOT NULL DEFAULT '[]'::jsonb,
  config_version integer NOT NULL DEFAULT 1,
  status varchar(16) NOT NULL DEFAULT 'draft',
  created_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS advisor_catalog_config_org_user_uq
  ON advisor_catalog_config (organization_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS advisor_catalog_config_org_slug_uq
  ON advisor_catalog_config (organization_id, advisor_slug);
CREATE INDEX IF NOT EXISTS advisor_catalog_config_org_status_idx
  ON advisor_catalog_config (organization_id, status);

CREATE TABLE IF NOT EXISTS catalog_embed_binding (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  config_id varchar(255) NOT NULL REFERENCES advisor_catalog_config(id) ON DELETE CASCADE,
  token_hash varchar(64) NOT NULL,
  token_prefix varchar(16) NOT NULL,
  allowed_origins jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_page_url text,
  pathname_strict boolean NOT NULL DEFAULT false,
  status varchar(16) NOT NULL DEFAULT 'active',
  expires_at timestamp,
  last_verified_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_embed_binding_token_hash_uq
  ON catalog_embed_binding (token_hash);
CREATE INDEX IF NOT EXISTS catalog_embed_binding_org_config_idx
  ON catalog_embed_binding (organization_id, config_id);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_embed_binding_one_active_uq
  ON catalog_embed_binding (organization_id, config_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS landing_theme (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  theme_key varchar(80) NOT NULL,
  version integer NOT NULL,
  manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_folder_ref text,
  status varchar(16) NOT NULL DEFAULT 'draft',
  created_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  published_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT landing_theme_version_check CHECK (version > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS landing_theme_org_key_version_uq
  ON landing_theme (organization_id, theme_key, version);
CREATE INDEX IF NOT EXISTS landing_theme_org_key_idx
  ON landing_theme (organization_id, theme_key);

CREATE TABLE IF NOT EXISTS advisor_landing_assignment (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  config_id varchar(255) NOT NULL REFERENCES advisor_catalog_config(id) ON DELETE CASCADE,
  theme_id varchar(255) NOT NULL REFERENCES landing_theme(id) ON DELETE RESTRICT,
  theme_version integer NOT NULL,
  custom_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_url_slug varchar(80),
  is_active boolean NOT NULL DEFAULT true,
  assigned_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  assigned_at timestamp NOT NULL DEFAULT now(),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS advisor_landing_assignment_org_config_uq
  ON advisor_landing_assignment (organization_id, config_id);
CREATE UNIQUE INDEX IF NOT EXISTS advisor_landing_assignment_org_slug_uq
  ON advisor_landing_assignment (organization_id, published_url_slug) WHERE published_url_slug IS NOT NULL;

CREATE TABLE IF NOT EXISTS advisor_catalog_publication_event (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  config_id varchar(255) NOT NULL REFERENCES advisor_catalog_config(id) ON DELETE CASCADE,
  action varchar(32) NOT NULL,
  actor_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS advisor_catalog_pub_event_org_config_idx
  ON advisor_catalog_publication_event (organization_id, config_id, occurred_at);
