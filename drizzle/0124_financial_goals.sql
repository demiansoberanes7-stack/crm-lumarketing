CREATE TABLE IF NOT EXISTS "financial_goal" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "name" varchar(120) NOT NULL,
  "target_amount" integer NOT NULL,
  "current_amount" integer DEFAULT 0 NOT NULL,
  "target_date" date,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "financial_goal_target_positive" CHECK ("target_amount" > 0),
  CONSTRAINT "financial_goal_progress_nonnegative" CHECK ("current_amount" >= 0),
  CONSTRAINT "financial_goal_progress_within_target" CHECK ("current_amount" <= "target_amount")
);
CREATE INDEX IF NOT EXISTS "financial_goal_org_idx" ON "financial_goal" ("organization_id");
CREATE INDEX IF NOT EXISTS "financial_goal_target_date_idx" ON "financial_goal" ("target_date");
