import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

/**
 * Idempotent repair for additive task columns on write paths. The migrator is
 * authoritative, but an older database image can still be finishing its ledger
 * when a task is created or updated. Adding the columns here keeps writes from
 * failing with `column start_at does not exist` until that happens.
 */
export async function ensureTaskWriteSchema(): Promise<void> {
  if (schemaIsComplete()) return;
  const db = getDb() as ReturnType<typeof getDb> & {
    execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
  };
  if (typeof db.execute !== "function") return;
  await db.execute(sql`ALTER TABLE project_task ADD COLUMN IF NOT EXISTS start_at timestamp`);
  await db.execute(sql`ALTER TABLE project_task ADD COLUMN IF NOT EXISTS end_at timestamp`);
  await db.execute(sql`ALTER TABLE project_task ADD COLUMN IF NOT EXISTS step_key varchar(100)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS project_task_project_step_idx ON project_task (project_id, step_key)`);
}
