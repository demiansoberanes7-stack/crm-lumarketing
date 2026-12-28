-- Mensaje nuevo: avisa al celular sin mandar un correo por cada mensaje. Solo cambia la regla que nadie ha ajustado.
UPDATE "alert_rule" SET "cooldown_minutes" = 1, "max_per_day" = 200, "channels" = '["push"]'::jsonb
WHERE "system_key" = 'conversation.message' AND "threshold_minutes" <= 1 AND "cooldown_minutes" = 15 AND "max_per_day" = 60;
