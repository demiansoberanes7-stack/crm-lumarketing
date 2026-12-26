-- Consumo de IA por día. Solo cuentas: nunca el texto que se envió o recibió.
CREATE TABLE IF NOT EXISTS "ai_usage" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "day" date NOT NULL,
  "source" varchar(20) NOT NULL,
  "model" varchar(120) NOT NULL,
  "calls" integer DEFAULT 0 NOT NULL,
  "failures" integer DEFAULT 0 NOT NULL,
  "input_tokens" bigint DEFAULT 0 NOT NULL,
  "output_tokens" bigint DEFAULT 0 NOT NULL,
  "elapsed_ms" bigint DEFAULT 0 NOT NULL,
  PRIMARY KEY ("organization_id","day","source","model")
);
