-- Qué puede hacer la IA de apoyo y qué propuso o hizo. Solo agrega dos tablas.
CREATE TABLE IF NOT EXISTS "assistant_capability" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "capability" varchar(40) NOT NULL,
  "level" varchar(16) NOT NULL,
  "updated_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id", "capability"),
  CONSTRAINT "assistant_capability_level_check" CHECK ("level" IN ('apagada', 'propone', 'sola'))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "assistant_action" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "message_id" varchar(255) REFERENCES "watsi_message"("id") ON DELETE set null,
  "capability" varchar(40) NOT NULL,
  "action" varchar(40) NOT NULL,
  "args" jsonb NOT NULL,
  "summary" text NOT NULL,
  "status" varchar(16) NOT NULL,
  "result" text,
  "result_ref" varchar(255),
  "expires_at" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "assistant_action_status_check" CHECK ("status" IN ('propuesta', 'ejecutando', 'hecha', 'descartada', 'fallida'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "assistant_action_org_capability_idx" ON "assistant_action" ("organization_id", "capability", "updated_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "assistant_action_message_idx" ON "assistant_action" ("message_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "assistant_action_user_idx" ON "assistant_action" ("user_id");--> statement-breakpoint
ALTER TABLE "assistant_capability" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_action" ENABLE ROW LEVEL SECURITY;
