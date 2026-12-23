import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { unlink } from "node:fs/promises";
import { gte, lte, and, eq, lt } from "drizzle-orm";
import { parseBody, withOwner } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { encryptSecret } from "@/lib/crypto";
import { buildCleanupPlan, CleanupSnapshotTooLargeError, CrossOrganizationCascadeError, sealLegacyCleanupBackups, TABLE_MAP } from "@/server/data-cleanup";
import { buildCleanupFileArchive, CleanupAttachmentError } from "@/server/data-cleanup-files";
import { requireVerifiedBackupBeforeCleanup } from "@/server/backups/service";

export const dynamic = "force-dynamic";

const deleteSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  allDates: z.boolean().optional().default(false),
  tables: z.array(z.string().min(1)).min(1),
  confirmations: z.array(z.string()).length(3),
});

const REQUIRED_CONFIRMATIONS = [
  "DELETE_DATABASE_RECORDS",
  "ACCEPT_CASCADE_DELETE",
  "ACCEPT_IRREVERSIBLE_DELETE",
] as const;

// Elimina primero las filas dependientes: así una selección amplia no hace
// fallar la transacción por FKs ni pierde los conteos por cascadas prematuras.
const DELETE_ORDER = [
  "messages", "contactNotes", "leadStageEvents", "projectStageEvents",
  "projectTasks", "quoteEvents", "propertyOfferEvents", "serviceOrderEvents",
  "productImages", "productCostLines", "branchInventories", "expedienteDocuments",
  "expedienteFolders", "payments", "offeredSlots", "outboundDeliveries",
  "agentTestCases", "emailMessages", "conversations", "leads", "charges",
  "caltodoTasks", "mediaAssets", "agentTestRuns", "automationExecutions",
  "inboundWebhookEvents", "bookings", "expenses", "adCreatives", "adSets",
  "conversionEvents", "adAttributions", "contractDocuments", "marketplaceOrders",
  "quotes", "projects", "contacts", "mcpAuthorizationCodes", "mcpAccessTokens",
  "mcpActionAudit",
  "serviceCosts", "supplierServices", "suppliers", "catalogProducts", "branches", "campaigns",
  "attributionEvents", "activityEvents", "googleAdsMetrics",
  "expedientes", "serviceOrders", "rentalContracts",
];

export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, deleteSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const { startDate, endDate, allDates, tables, confirmations } = body.data;
  if (confirmations.some((confirmation, index) => confirmation !== REQUIRED_CONFIRMATIONS[index])) {
    return Response.json(
      { error: { code: "confirmation_required", message: "Completa las tres confirmaciones antes de eliminar datos." } },
      { status: 428 }
    );
  }
  if (new Set(tables).size !== tables.length) {
    return Response.json({ error: { code: "duplicate_tables", message: "No repitas tablas en la selección." } }, { status: 422 });
  }
  const unknownTable = tables.find((key) => !TABLE_MAP[key]);
  if (unknownTable) {
    return Response.json({ error: { code: "unknown_table", message: `Tabla desconocida: ${unknownTable}` } }, { status: 422 });
  }
  try {
    await requireVerifiedBackupBeforeCleanup();
  } catch (error) {
    return Response.json(
      { error: { code: "verified_backup_required", message: publicMessage(error, "Se requiere un respaldo verificado antes de limpiar.") } },
      { status: 409 }
    );
  }
  if (!allDates && (!startDate || !endDate)) {
    return Response.json({ error: { code: "missing_dates", message: "Selecciona ambas fechas o elige todo el historial." } }, { status: 422 });
  }

  const start = allDates ? null : new Date(`${startDate}T00:00:00.000Z`);
  const end = allDates ? null : new Date(`${endDate}T23:59:59.999Z`);

  if (!allDates && (Number.isNaN(start?.getTime()) || Number.isNaN(end?.getTime()))) {
    return Response.json({ error: { code: "invalid_dates", message: "El rango de fechas no es válido." } }, { status: 422 });
  }
  if (start && end && start > end) {
    return Response.json(
      { error: { code: "invalid_dates", message: "La fecha de inicio debe ser anterior a la fecha fin" } },
      { status: 422 }
    );
  }

  const backupId = newId("dataCleanupBackup");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await sealLegacyCleanupBackups(session.organizationId);

  const plan = await (async () => {
    try {
      // Snapshot, cifrado y borrado comparten transacción. Ninguna cascada
      // queda fuera de la copia ni se borra sin una copia cifrada persistida.
      return await db.transaction(async (tx) => {
        await tx.delete(schema.dataCleanupBackup).where(and(
          eq(schema.dataCleanupBackup.organizationId, session.organizationId),
          lt(schema.dataCleanupBackup.expiresAt, new Date())
        ));
        const snapshot = await buildCleanupPlan(tx, session.organizationId, tables, start, end);
        const fileArchive = await buildCleanupFileArchive(session.organizationId, snapshot.records);
        const serialized = JSON.stringify(snapshot.records, (_key, value) =>
          typeof value === "bigint" ? { __crmType: "bigint", value: value.toString() } : value
        ) ?? "{}";
        if (Buffer.byteLength(serialized, "utf8") > 128 * 1024 * 1024) {
          throw new CleanupSnapshotTooLargeError();
        }
        const encrypted = encryptSecret(serialized);

        await tx.insert(schema.dataCleanupBackup).values({
          id: backupId,
          organizationId: session.organizationId,
          requestedBy: session.userId,
          scope: { allDates, startDate: startDate ?? null, endDate: endDate ?? null, tables },
          records: {},
          recordsCiphertext: encrypted.cipher,
          recordsIv: encrypted.iv,
          recordsTag: encrypted.tag,
          filesCiphertext: fileArchive.ciphertext,
          filesIv: fileArchive.iv,
          filesTag: fileArchive.tag,
          filesManifest: fileArchive.manifest,
          recordCount: snapshot.totalCount,
          expiresAt,
        });

        const order = [...DELETE_ORDER, ...tables.filter((key) => !DELETE_ORDER.includes(key))];
        for (const tableKey of order) {
          if (!tables.includes(tableKey)) continue;
          const mapping = TABLE_MAP[tableKey]!;
          await tx.delete(mapping.table).where(and(
            eq(mapping.orgColumn, session.organizationId),
            start ? gte(mapping.dateColumn, start) : undefined,
            end ? lte(mapping.dateColumn, end) : undefined
          ));
        }
        return { snapshot, fileArchive };
      });
    } catch (error) {
      if (error instanceof CrossOrganizationCascadeError) {
        return Response.json(
          { error: { code: "cross_organization_cascade", message: error.message } },
          { status: 409 }
        );
      }
      if (error instanceof CleanupAttachmentError) {
        return Response.json(
          { error: { code: "attachment_backup_failed", message: error.message } },
          { status: 422 }
        );
      }
      if (error instanceof CleanupSnapshotTooLargeError) {
        return Response.json(
          { error: { code: "backup_too_large", message: error.message } },
          { status: 413 }
        );
      }
      throw error;
    }
  })();
  if (plan instanceof Response) return plan;

  const fileCleanup = await Promise.allSettled(
    plan.fileArchive.pathsToDelete.map((path) => unlink(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    }))
  );
  const fileCleanupFailures = fileCleanup.filter((result) => result.status === "rejected").length;

  const message = fileCleanupFailures > 0
    ? `${plan.snapshot.totalCount.toLocaleString()} registros eliminados y respaldados. No se pudieron retirar ${fileCleanupFailures} archivos locales; revisa el respaldo antes de reintentar.`
    : `${plan.snapshot.totalCount.toLocaleString()} registro${plan.snapshot.totalCount !== 1 ? "s" : ""} eliminado${plan.snapshot.totalCount !== 1 ? "s" : ""}`;

  return Response.json({
    deleted: plan.snapshot.totalCount,
    cascaded: Object.values(plan.snapshot.cascadeCounts).reduce((sum, count) => sum + count, 0),
    backupId,
    backupUrl: `/api/admin/data-cleanup/backups/${backupId}`,
    filesUrl: plan.fileArchive.ciphertext ? `/api/admin/data-cleanup/backups/${backupId}/files` : null,
    fileCleanupFailures,
    allDates,
    message,
    results: plan.snapshot.directCounts,
    cascadeResults: plan.snapshot.cascadeCounts,
  });
});
