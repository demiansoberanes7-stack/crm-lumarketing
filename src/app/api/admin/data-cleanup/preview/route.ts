import { z } from "zod";
import { gte, lte, and, sql } from "drizzle-orm";
import { parseBody, withOwner } from "@/lib/api";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { TABLE_MAP } from "@/server/data-cleanup";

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

  const counts: Record<string, number> = {};

  for (const tableKey of tables) {
    const mapping = TABLE_MAP[tableKey];
    if (!mapping) continue;

    const [result] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(mapping.table)
      .where(
        and(
          scoped(mapping.orgColumn, session.organizationId),
          start ? gte(mapping.dateColumn, start) : undefined,
          end ? lte(mapping.dateColumn, end) : undefined
        )
      );
    counts[tableKey] = result?.count ?? 0;
  }

  return Response.json({ counts });
});
