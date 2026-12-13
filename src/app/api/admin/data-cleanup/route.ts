import { z } from "zod";
import { gte, lte, and, sql } from "drizzle-orm";
import { parseBody, withOwner } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { TABLE_MAP } from "@/server/data-cleanup";

export const dynamic = "force-dynamic";

const deleteSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  allDates: z.boolean().optional().default(false),
  tables: z.array(z.string().min(1)).min(1),
});

// Elimina primero las filas dependientes: así una selección amplia no hace
// fallar la transacción por FKs ni pierde los conteos por cascadas prematuras.
const DELETE_ORDER = [
  "messages", "contactNotes", "leadStageEvents", "projectStageEvents",
  "projectTasks", "quoteEvents", "payments", "offeredSlots", "outboundDeliveries",
  "agentTestCases", "emailMessages", "conversations", "leads", "charges",
  "caltodoTasks", "mediaAssets", "agentTestRuns", "bookings", "expenses",
  "quotes", "projects", "contacts", "mcpAuthorizationCodes", "mcpAccessTokens",
  "mcpActionAudit",
  "serviceCosts", "suppliers",
];

export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, deleteSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const { startDate, endDate, allDates, tables } = body.data;
  if (new Set(tables).size !== tables.length) {
    return Response.json({ error: { code: "duplicate_tables", message: "No repitas tablas en la selección." } }, { status: 422 });
  }
  const unknownTable = tables.find((key) => !TABLE_MAP[key]);
  if (unknownTable) {
    return Response.json({ error: { code: "unknown_table", message: `Tabla desconocida: ${unknownTable}` } }, { status: 422 });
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

  let totalDeleted = 0;
  const results: Record<string, number> = {};
  const records: Record<string, unknown[]> = {};
  const backupId = newId("dataCleanupBackup");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const whereFor = (tableKey: string) => {
    const mapping = TABLE_MAP[tableKey]!;
    return and(
      scoped(mapping.orgColumn, session.organizationId),
      start ? gte(mapping.dateColumn, start) : undefined,
      end ? lte(mapping.dateColumn, end) : undefined
    );
  };

  // Lee los conteos antes de cualquier DELETE/cascade y aplica todo de forma
  // atómica, independientemente del orden en que se seleccionaron las tablas.
  await db.transaction(async (tx) => {
    for (const tableKey of tables) {
      const mapping = TABLE_MAP[tableKey];
      const rows = await tx
        .select()
        .from(mapping!.table)
        .where(whereFor(tableKey));
      records[tableKey] = rows as unknown[];
      const [countResult] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(mapping!.table)
        .where(whereFor(tableKey));
      results[tableKey] = countResult?.count ?? 0;
      totalDeleted += results[tableKey]!;
    }

    await tx.insert(schema.dataCleanupBackup).values({
      id: backupId,
      organizationId: session.organizationId,
      requestedBy: session.userId,
      scope: { allDates, startDate: startDate ?? null, endDate: endDate ?? null, tables },
      records: JSON.parse(JSON.stringify(records)) as Record<string, unknown[]>,
      recordCount: totalDeleted,
      expiresAt,
    });

    const order = [...DELETE_ORDER, ...tables.filter((key) => !DELETE_ORDER.includes(key))];
    for (const tableKey of order) {
      if (!tables.includes(tableKey)) continue;
      const mapping = TABLE_MAP[tableKey]!;
      await tx.delete(mapping.table).where(whereFor(tableKey));
    }
  });

  return Response.json({
    deleted: totalDeleted,
    backupId,
    backupUrl: `/api/admin/data-cleanup/backups/${backupId}`,
    allDates,
    message: `${totalDeleted.toLocaleString()} registro${totalDeleted !== 1 ? "s" : ""} eliminado${totalDeleted !== 1 ? "s" : ""}`,
    results,
  });
});
