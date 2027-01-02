-- Avisar siempre que la IA se apaga en una conversación: sin espera entre avisos.
-- Solo toca la regla del sistema que nadie ha cambiado.
UPDATE "alert_rule" SET "name" = 'Seguimiento humano', "cooldown_minutes" = 0, "max_per_day" = 200
WHERE "system_key" = 'conversation.handoff' AND "updated_by" IS NULL
  AND "name" = 'Markitos pide una persona' AND "cooldown_minutes" = 30 AND "max_per_day" = 20;
