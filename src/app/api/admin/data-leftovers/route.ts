import { eq } from "drizzle-orm";
import { apiError, parseBody, withOwner } from "@/lib/api";
import type { LeftoversOverview } from "@/lib/data-leftovers";
import { leftoversRequestSchema } from "@/lib/data-leftovers";
import { getDb, schema } from "@/lib/db";
import { publicMessage } from "@/lib/public-error";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { requireVerifiedBackupBeforeCleanup } from "@/server/backups/service";
import { CleanupSnapshotTooLargeError, CrossOrganizationCascadeError } from "@/server/data-cleanup";
import { CleanupAttachmentError } from "@/server/data-cleanup-files";
import { deleteLeftovers, LeftoversChangedError, listLeftovers, previewLeftovers } from "@/server/data-leftovers";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "cache-control": "no-store" } };

/** Mensaje de bloqueo, o `null` si ya hay un respaldo externo verificado. */
async function backupBlock(): Promise<string | null> {
  try {
    await requireVerifiedBackupBeforeCleanup();
    return null;
  } catch (error) {
    return publicMessage(error, "Se requiere un respaldo verificado antes de limpiar.");
  }
}

/** Solo el negocio activo de la sesión: cambiar de negocio cambia la lista. */
export const GET = withOwner(async (session) => {
  if (!(await isInstanceOwner(session.userId))) {
    return apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ver los datos borrados.");
  }
  const [[organization], message, groups] = await Promise.all([
    getDb().select({ name: schema.organization.name }).from(schema.organization)
      .where(eq(schema.organization.id, session.organizationId)).limit(1),
    backupBlock(),
    listLeftovers(session.organizationId),
  ]);
  const overview: LeftoversOverview = {
    organizationName: organization?.name ?? "Este negocio",
    backup: { ready: message === null, message },
    groups,
  };
  return Response.json(overview, NO_STORE);
});

export const POST = withOwner(async (session, req: Request) => {
  if (!(await isInstanceOwner(session.userId))) {
    return apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede borrar estos datos.");
  }
  const parsed = await parseBody(req, leftoversRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { action, target } = parsed.data;

  try {
    if (action === "preview") {
      return Response.json(await previewLeftovers(session.organizationId, target), NO_STORE);
    }
    const blocked = await backupBlock();
    if (blocked) return apiError(409, "verified_backup_required", blocked);

    const [[organization], [user]] = await Promise.all([
      getDb().select({ name: schema.organization.name }).from(schema.organization)
        .where(eq(schema.organization.id, session.organizationId)).limit(1),
      getDb().select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, session.userId)).limit(1),
    ]);
    if (!organization || !user) return apiError(401, "operator_not_found", "No se pudo identificar al operador de la instancia.");
    const { backupId, hasFiles, ...result } = await deleteLeftovers(
      { organizationId: session.organizationId, organizationName: organization.name, userId: session.userId, email: user.email },
      target
    );
    return Response.json({
      ...result,
      backupUrl: backupId ? `/api/admin/data-cleanup/backups/${backupId}` : null,
      filesUrl: backupId && hasFiles ? `/api/admin/data-cleanup/backups/${backupId}/files` : null,
    });
  } catch (error) {
    if (error instanceof LeftoversChangedError) return apiError(409, "leftovers_changed", error.message);
    if (error instanceof CrossOrganizationCascadeError) return apiError(409, "cross_organization_cascade", error.message);
    if (error instanceof CleanupAttachmentError) return apiError(422, "attachment_backup_failed", error.message);
    if (error instanceof CleanupSnapshotTooLargeError) {
      return apiError(413, "backup_too_large", "La copia de seguridad excede el límite. No se borró nada; elige menos registros.");
    }
    throw error;
  }
});
