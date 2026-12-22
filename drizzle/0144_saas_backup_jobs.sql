CREATE TABLE IF NOT EXISTS saas_backup_job (
  id varchar(255) PRIMARY KEY,
  kind varchar(20) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'queued',
  backup_run_id varchar(255) REFERENCES saas_backup_run(id) ON DELETE SET NULL,
  idempotency_key varchar(120),
  active_key varchar(160),
  actor_user_id varchar(255) NOT NULL,
  stage varchar(40) NOT NULL DEFAULT 'queued',
  progress integer NOT NULL DEFAULT 0,
  result jsonb,
  failure_code varchar(64),
  failure_message text,
  attempts integer NOT NULL DEFAULT 0,
  heartbeat_at timestamp,
  started_at timestamp,
  finished_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS saas_backup_job_idempotency_uq ON saas_backup_job (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS saas_backup_job_active_uq ON saas_backup_job (active_key) WHERE active_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS saas_backup_job_queue_idx ON saas_backup_job (status, created_at);
