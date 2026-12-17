CREATE TABLE IF NOT EXISTS analytics_experiment (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  metric varchar(60) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'borrador',
  created_by varchar(255),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS analytics_experiment_variant (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  experiment_id varchar(255) NOT NULL REFERENCES analytics_experiment(id) ON DELETE CASCADE,
  label varchar(80) NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_control boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS analytics_experiment_assignment (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  experiment_id varchar(255) NOT NULL REFERENCES analytics_experiment(id) ON DELETE CASCADE,
  variant_id varchar(255) NOT NULL REFERENCES analytics_experiment_variant(id) ON DELETE CASCADE,
  entity_type varchar(40) NOT NULL,
  entity_id varchar(255) NOT NULL,
  assigned_at timestamp NOT NULL DEFAULT now(),
  outcome boolean,
  outcome_cents integer,
  recorded_at timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS analytics_experiment_assignment_uq
  ON analytics_experiment_assignment (organization_id, experiment_id, entity_type, entity_id);
CREATE INDEX IF NOT EXISTS analytics_experiment_assignment_org_exp_idx
  ON analytics_experiment_assignment (organization_id, experiment_id);
