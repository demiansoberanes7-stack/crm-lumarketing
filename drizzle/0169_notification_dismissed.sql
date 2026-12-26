-- Borrar un aviso de la campana. La fila se conserva: el historial de envíos la usa.
ALTER TABLE "notification" ADD COLUMN IF NOT EXISTS "dismissed_at" timestamp;
