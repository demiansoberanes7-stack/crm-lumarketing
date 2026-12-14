import { eq } from "drizzle-orm";
import { apiError, withOwner } from "@/lib/api";
import { decryptSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { sealLegacyCleanupBackups } from "@/server/data-cleanup";

export const dynamic = "force-dynamic";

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
  if (!backup.filesCiphertext || !backup.filesIv || !backup.filesTag) {
    return apiError(404, "backup_files_not_found", "Este respaldo no contiene adjuntos para descargar");
  }

  const archiveBase64 = decryptSecret({
    cipher: backup.filesCiphertext,
    iv: backup.filesIv,
    tag: backup.filesTag,
  });
  const filename = `respaldo-adjuntos-${backup.createdAt.toISOString().slice(0, 10)}.zip`;
  return new Response(new Uint8Array(Buffer.from(archiveBase64, "base64")), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
