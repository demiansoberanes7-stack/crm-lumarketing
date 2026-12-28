-- El aviso de mensaje nuevo ahora sale al momento. Solo cambia la regla que nadie ha ajustado.
UPDATE "alert_rule" SET "threshold_minutes" = NULL, "cooldown_minutes" = 1, "max_per_day" = 200, "channels" = '["push"]'::jsonb
WHERE "system_key" = 'conversation.message' AND "threshold_minutes" = 1 AND "cooldown_minutes" = 15 AND "max_per_day" = 60;
--> statement-breakpoint
UPDATE "alert_rule" SET "threshold_minutes" = NULL WHERE "event_type" = 'conversation.message';
