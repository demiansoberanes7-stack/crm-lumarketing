import { eq } from "drizzle-orm";
import { withOwner, apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";
import { sealLegacyCleanupBackups } from "@/server/data-cleanup";

export const dynamic = "force-dynamic";

function csvCell(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  return `"${text.replace(/"/g, '""')}"`;
}

export const GET = withOwner(async (session, _req: Request, context: { params: Promise<{ id: string }> }) => {
  const { id } = await context.params;
  const db = getDb();
  await sealLegacyCleanupBackups(session.organizationId);
  const [backup] = await db
    .select()
    .from(schema.dataCleanupBackup)
    .where(scoped(schema.dataCleanupBackup.organizationId, session.organizationId, eq(schema.dataCleanupBackup.id, id)))
    .limit(1);

  if (!backup) return apiError(404, "backup_not_found", "Respaldo no encontrado");
  if (backup.expiresAt.getTime() < Date.now()) {
    await db
      .delete(schema.dataCleanupBackup)
      .where(scoped(schema.dataCleanupBackup.organizationId, session.organizationId, eq(schema.dataCleanupBackup.id, id)));
    return apiError(410, "backup_expired", "El respaldo ya expiró");
  }

  let records: Record<string, unknown[]>;
  if (backup.recordsCiphertext && backup.recordsIv && backup.recordsTag) {
    const plaintext = decryptSecret({
      cipher: backup.recordsCiphertext,
      iv: backup.recordsIv,
      tag: backup.recordsTag,
    });
    records = JSON.parse(plaintext) as Record<string, unknown[]>;
  } else {
    // Migration path for backups written before encryption was introduced:
    // seal them before returning any CSV and immediately remove DB plaintext.
    records = (backup.records ?? {}) as Record<string, unknown[]>;
    const encrypted = encryptSecret(JSON.stringify(records));
    await db
      .update(schema.dataCleanupBackup)
      .set({
        records: {},
        recordsCiphertext: encrypted.cipher,
        recordsIv: encrypted.iv,
        recordsTag: encrypted.tag,
      })
      .where(scoped(schema.dataCleanupBackup.organizationId, session.organizationId, eq(schema.dataCleanupBackup.id, id)));
  }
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
