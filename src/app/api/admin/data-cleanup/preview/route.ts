import { z } from "zod";
import { parseBody, withOwner } from "@/lib/api";
import { getDb } from "@/lib/db";
import { buildCleanupPlan, ContactHasClosingsError, CrossOrganizationCascadeError, TABLE_MAP } from "@/server/data-cleanup";

export const dynamic = "force-dynamic";

const previewSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  allDates: z.boolean().optional().default(false),
  tables: z.array(z.string().min(1)).min(1),
});

export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, previewSchema);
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

  try {
    const plan = await db.transaction((tx) =>
      buildCleanupPlan(tx, session.organizationId, tables, start, end)
    );
    return Response.json({
      counts: plan.directCounts,
      cascadeCounts: plan.cascadeCounts,
      totalCount: plan.totalCount,
    });
  } catch (error) {
    if (error instanceof ContactHasClosingsError) return Response.json({ error: { code: "has_closings", message: error.message } }, { status: 409 });
    if (error instanceof CrossOrganizationCascadeError) {
      return Response.json(
        { error: { code: "cross_organization_cascade", message: error.message } },
        { status: 409 }
      );
    }
    throw error;
  }
});
