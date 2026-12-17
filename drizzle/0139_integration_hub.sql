-- 0139 — Integration Hub: campos extensibles para estado de conexión, firmas y normalización de payloads.
ALTER TABLE "connect_integration"
  ADD COLUMN IF NOT EXISTS "connection_state" jsonb,
  ADD COLUMN IF NOT EXISTS "signature_algorithm" varchar(32) NOT NULL DEFAULT 'hmac-sha256',
  ADD COLUMN IF NOT EXISTS "payload_normalization" jsonb,
  ADD COLUMN IF NOT EXISTS "last_event_at" timestamp,
  ADD COLUMN IF NOT EXISTS "event_count" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "duplicate_events_filtered" integer NOT NULL DEFAULT 0;

-- Schema por defecto si la columna quedó nula (idempotencia en despliegues previos):
UPDATE "connect_integration"
SET "connection_state" = '{"connectedAt": null, "lastCheckedAt": null, "status": "pending", "details": null}'::jsonb
WHERE "connection_state" IS NULL;

UPDATE "connect_integration"
SET "payload_normalization" = '{"normalizeNumbers": true, "normalizeEmails": true, "dateFormat": "YYYY-MM-DD", "excludeFields": []}'::jsonb
WHERE "payload_normalization" IS NULL;
