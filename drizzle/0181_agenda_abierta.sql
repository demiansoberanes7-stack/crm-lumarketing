-- La agenda nace abierta un año: con 7 días la IA no podía aceptar otra fecha.
-- Solo cambia a quien seguía con el valor de fábrica.
ALTER TABLE "calendar_settings" ALTER COLUMN "max_days_ahead" SET DEFAULT 365;--> statement-breakpoint
UPDATE "calendar_settings" SET "max_days_ahead" = 365 WHERE "max_days_ahead" = 7;--> statement-breakpoint
-- «Cita nueva» avisa también a administración aunque el cliente tenga asesor.
-- Una regla ya ajustada a mano no se toca.
UPDATE "alert_rule" SET "recipients" = jsonb_set("recipients"::jsonb, '{admins}', 'true')
WHERE "system_key" = 'booking.created'
  AND "recipients"::jsonb = '{"responsible":true,"admins":false,"groupIds":[],"userIds":[]}'::jsonb;
