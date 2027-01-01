import { desc, eq, gte, sql } from "drizzle-orm";
import { streakOf } from "@/components/effects/math";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { dayIsoInTz } from "@/lib/time/slots";
import { getSettings } from "@/server/agenda/settings";

const DAYS = 90;

/**
 * Días seguidos en los que esta persona terminó alguna tarea suya. El CRM no
 * guarda la hora exacta en que se terminó: cuenta el último cambio de la tarea.
 */
export async function taskStreak(session: SessionContext, now = new Date()): Promise<number> {
  const { timezone } = await getSettings(session.organizationId, session.userId);
  const doneAt = sql<string>`coalesce(${schema.projectTask.resolvedAt}, ${schema.projectTask.updatedAt})`;
  const rows = await getDb()
    .select({ at: doneAt.mapWith(schema.projectTask.updatedAt) })
    .from(schema.projectTask)
    .where(scoped(
      schema.projectTask.organizationId, session.organizationId,
      eq(schema.projectTask.assigneeId, session.userId),
      eq(schema.projectTask.estado, "terminado"),
      gte(schema.projectTask.updatedAt, new Date(now.getTime() - DAYS * 86_400_000))
    ))
    .orderBy(desc(doneAt))
    .limit(1_000);
  return streakOf(rows.map((row) => dayIsoInTz(row.at, timezone)), dayIsoInTz(now, timezone));
}
