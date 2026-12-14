ALTER TABLE booking
  ADD COLUMN IF NOT EXISTS activity_type varchar(20) NOT NULL DEFAULT 'cita';

UPDATE booking
SET activity_type = 'bloqueo'
WHERE kind = 'block'
  AND activity_type = 'cita';

CREATE INDEX IF NOT EXISTS booking_org_activity_type_idx
  ON booking (organization_id, activity_type);
