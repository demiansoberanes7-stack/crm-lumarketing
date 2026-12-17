CREATE TABLE IF NOT EXISTS analytics_target (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id varchar(255),
  month varchar(7) NOT NULL,
  target_cents integer NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS analytics_target_org_user_month_uq
  ON analytics_target (organization_id, user_id, month);
CREATE UNIQUE INDEX IF NOT EXISTS analytics_target_org_team_month_uq
  ON analytics_target (organization_id, month) WHERE user_id IS NULL;
