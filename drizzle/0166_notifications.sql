-- Centro de notificaciones, fase 2 (specs/025). Solo agrega tablas: no toca las existentes.
CREATE TABLE IF NOT EXISTS "alert_rule" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"scope" varchar(12) DEFAULT 'empresa' NOT NULL,
	"system_key" varchar(60),
	"name" varchar(120) NOT NULL,
	"description" varchar(500),
	"event_type" varchar(60) NOT NULL,
	"match" varchar(3) DEFAULT 'all' NOT NULL,
	"conditions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"threshold_minutes" integer,
	"min_count" integer DEFAULT 1 NOT NULL,
	"window_minutes" integer,
	"priority" varchar(12) NOT NULL,
	"recipients" jsonb NOT NULL,
	"schedule" jsonb,
	"cooldown_minutes" integer DEFAULT 30 NOT NULL,
	"max_per_day" integer DEFAULT 20 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"updated_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "alert_rule_scope_check" CHECK ("scope" IN ('empresa', 'plataforma')),
	CONSTRAINT "alert_rule_match_check" CHECK ("match" IN ('all', 'any')),
	CONSTRAINT "alert_rule_priority_check" CHECK ("priority" IN ('informativa', 'baja', 'media', 'alta', 'critica'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "alert_rule_org_system_uq" ON "alert_rule" USING btree ("organization_id","system_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "alert_rule_org_event_idx" ON "alert_rule" USING btree ("organization_id","event_type");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "alert_rule_state" (
	"rule_id" varchar(255) NOT NULL REFERENCES "alert_rule"("id") ON DELETE cascade,
	"subject_key" varchar(255) NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"last_notified_at" timestamp,
	"suppressed" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "alert_rule_state_pk" PRIMARY KEY ("rule_id","subject_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "app_event" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"scope" varchar(12) DEFAULT 'empresa' NOT NULL,
	"type" varchar(60) NOT NULL,
	"category" varchar(20) NOT NULL,
	"severity" varchar(12) DEFAULT 'informativa' NOT NULL,
	"sensitivity" varchar(12) DEFAULT 'normal' NOT NULL,
	"subject_type" varchar(30),
	"subject_id" varchar(255),
	"actor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"rule_id" varchar(255) REFERENCES "alert_rule"("id") ON DELETE cascade,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"correlation_id" varchar(255),
	"dedupe_key" varchar(255),
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"run_at" timestamp DEFAULT now() NOT NULL,
	"last_error" varchar(500),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"processed_at" timestamp,
	CONSTRAINT "app_event_scope_check" CHECK ("scope" IN ('empresa', 'plataforma')),
	CONSTRAINT "app_event_status_check" CHECK ("status" IN ('pending', 'processed', 'failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "app_event_dedupe_uq" ON "app_event" USING btree ("organization_id","dedupe_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_event_pending_idx" ON "app_event" USING btree ("run_at") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_event_org_type_idx" ON "app_event" USING btree ("organization_id","type","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_event_created_idx" ON "app_event" USING btree ("created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notification" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"scope" varchar(12) DEFAULT 'empresa' NOT NULL,
	"user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
	"rule_id" varchar(255) REFERENCES "alert_rule"("id") ON DELETE set null,
	"event_id" varchar(255) NOT NULL,
	"event_type" varchar(60) NOT NULL,
	"module" varchar(30) NOT NULL,
	"priority" varchar(12) NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" varchar(500),
	"href" varchar(300),
	"subject_type" varchar(30),
	"subject_id" varchar(255),
	"contact_id" varchar(255) REFERENCES "contact"("id") ON DELETE cascade,
	"occurrences" integer DEFAULT 1 NOT NULL,
	"delivered_at" timestamp,
	"read_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_scope_check" CHECK ("scope" IN ('empresa', 'plataforma')),
	CONSTRAINT "notification_priority_check" CHECK ("priority" IN ('informativa', 'baja', 'media', 'alta', 'critica'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notification_event_rule_user_uq" ON "notification" USING btree ("event_id","rule_id","user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notification_user_idx" ON "notification" USING btree ("user_id","organization_id","delivered_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notification_org_idx" ON "notification" USING btree ("organization_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notification_contact_idx" ON "notification" USING btree ("contact_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notification_delivery" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"notification_id" varchar(255) NOT NULL REFERENCES "notification"("id") ON DELETE cascade,
	"channel" varchar(20) NOT NULL,
	"status" varchar(12) DEFAULT 'PENDING' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp DEFAULT now() NOT NULL,
	"last_error" varchar(500),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"sent_at" timestamp,
	CONSTRAINT "notification_delivery_status_check" CHECK ("status" IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'RETRYING', 'CANCELLED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notification_delivery_channel_uq" ON "notification_delivery" USING btree ("notification_id","channel");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notification_delivery_due_idx" ON "notification_delivery" USING btree ("next_attempt_at") WHERE "status" IN ('PENDING', 'PROCESSING', 'RETRYING');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notification_delivery_org_idx" ON "notification_delivery" USING btree ("organization_id","created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notification_preference" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
	"min_priority" varchar(12) DEFAULT 'informativa' NOT NULL,
	"muted_modules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"schedule" jsonb,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notification_preference_user_uq" ON "notification_preference" USING btree ("organization_id","user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notification_group" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"system_key" varchar(40),
	"name" varchar(80) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notification_group_org_name_uq" ON "notification_group" USING btree ("organization_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notification_group_org_system_uq" ON "notification_group" USING btree ("organization_id","system_key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notification_group_member" (
	"group_id" varchar(255) NOT NULL REFERENCES "notification_group"("id") ON DELETE cascade,
	"user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	CONSTRAINT "notification_group_member_pk" PRIMARY KEY ("group_id","user_id")
);
