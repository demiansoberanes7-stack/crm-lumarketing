-- Notas de voz: cola durable de transcripción, una fila por audio.
CREATE TABLE IF NOT EXISTS "voice_transcription" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"conversation_id" varchar(255) NOT NULL REFERENCES "conversation"("id") ON DELETE cascade,
	"message_id" varchar(255) NOT NULL REFERENCES "message"("id") ON DELETE cascade,
	"asset_id" varchar(255) NOT NULL REFERENCES "media_asset"("id") ON DELETE cascade,
	"trigger" varchar(20) DEFAULT 'inbound' NOT NULL,
	"auto_reply" boolean DEFAULT false NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"run_at" timestamp DEFAULT now() NOT NULL,
	"locked_until" timestamp,
	"lock_token" varchar(255),
	"error_code" varchar(40),
	"model" varchar(120),
	"language" varchar(40),
	"confidence" real,
	"duration_seconds" real,
	"provider_ms" integer,
	"requested_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "voice_transcription_status_check" CHECK ("status" IN ('pending', 'running', 'completed', 'uncertain', 'no_speech', 'failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "voice_transcription_asset_uq" ON "voice_transcription" USING btree ("asset_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "voice_transcription_due_idx" ON "voice_transcription" USING btree ("status","run_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "voice_transcription_conversation_idx" ON "voice_transcription" USING btree ("conversation_id","status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "voice_transcription_org_idx" ON "voice_transcription" USING btree ("organization_id","created_at");
