CREATE TABLE IF NOT EXISTS analytics_model_version (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  version varchar(40) NOT NULL,
  trained_at timestamp,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(20) NOT NULL DEFAULT 'activo',
  notes text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS analytics_model_version_org_name_version_uq
  ON analytics_model_version (organization_id, name, version);
CREATE TABLE IF NOT EXISTS analytics_prediction_log (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  model_version_id varchar(255) NOT NULL REFERENCES analytics_model_version(id) ON DELETE CASCADE,
  entity_type varchar(40) NOT NULL,
  entity_id varchar(255) NOT NULL,
  predicted_probability numeric(6,5),
  outcome boolean,
  predicted_at timestamp NOT NULL DEFAULT now(),
  recorded_at timestamp
);
CREATE INDEX IF NOT EXISTS analytics_prediction_log_org_model_idx
  ON analytics_prediction_log (organization_id, model_version_id, predicted_at);
CREATE UNIQUE INDEX IF NOT EXISTS analytics_prediction_log_uq
  ON analytics_prediction_log (organization_id, model_version_id, entity_type, entity_id);
