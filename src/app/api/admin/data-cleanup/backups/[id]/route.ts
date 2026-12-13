import { eq } from "drizzle-orm";
import { withOwner, apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

function csvCell(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  return `"${text.replace(/"/g, '""')}"`;
}

export const GET = withOwner(async (session, _req: Request, context: { params: Promise<{ id: string }> }) => {
  const { id } = await context.params;
  const db = getDb();
  const [backup] = await db
    .select()
    .from(schema.dataCleanupBackup)
    .where(scoped(schema.dataCleanupBackup.organizationId, session.organizationId, eq(schema.dataCleanupBackup.id, id)))
    .limit(1);

  if (!backup) return apiError(404, "backup_not_found", "Respaldo no encontrado");
  if (backup.expiresAt.getTime() < Date.now()) return apiError(410, "backup_expired", "El respaldo ya expiró");

  const records = backup.records as Record<string, unknown[]>;
  const lines = ["tabla,registro_id,organizacion_id,fecha_respaldo,registro_json"];
  for (const [table, rows] of Object.entries(records)) {
    for (const row of rows) {
      const value = row as Record<string, unknown>;
      lines.push([
        table,
        value.id,
        value.organizationId ?? session.organizationId,
        backup.createdAt.toISOString(),
        JSON.stringify(value),
      ].map(csvCell).join(","));
    }
  }

  const filename = `respaldo-limpieza-${backup.createdAt.toISOString().slice(0, 10)}.csv`;
  return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv;charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
