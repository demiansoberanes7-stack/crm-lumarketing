-- 0105 — Las reservas y visitas representan instantes, no fechas flotantes.
-- Los valores legacy se escribieron como UTC en columnas timestamp sin zona;
-- AT TIME ZONE 'UTC' conserva ese instante al convertirlos a timestamptz.

ALTER TABLE "booking"
  ALTER COLUMN "scheduled_at" TYPE timestamptz
  USING "scheduled_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "visita_inmobiliaria"
  ALTER COLUMN "scheduled_at" TYPE timestamptz
  USING "scheduled_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "visita_inmobiliaria_evento"
  ALTER COLUMN "scheduled_at" TYPE timestamptz
  USING "scheduled_at" AT TIME ZONE 'UTC';
