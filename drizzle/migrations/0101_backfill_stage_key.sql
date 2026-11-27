-- 0101_backfill_stage_key.sql
-- Backfill stage_key per organization from pipeline_stage
UPDATE pipeline_stage
SET stage_key = LOWER(pipeline_stage)
WHERE stage_key IS NULL OR stage_key = '';

-- Ensure uniqueness per organization + pipeline + stage
CREATE UNIQUE INDEX IF NOT EXISTS stage_org_pipeline_stage_uq
ON pipeline_stage (organization_id, pipeline_key, stage_key);

-- Index on pipeline_key for fast lookups
CREATE INDEX IF NOT EXISTS idx_pipeline_key ON pipeline_stage (pipeline_key);