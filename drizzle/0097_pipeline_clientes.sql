ALTER TABLE pipeline_stage
  ADD COLUMN IF NOT EXISTS pipeline varchar(20) NOT NULL DEFAULT 'prospectos';

CREATE INDEX IF NOT EXISTS stage_org_pipeline_pos_idx
  ON pipeline_stage (organization_id, pipeline, position);
