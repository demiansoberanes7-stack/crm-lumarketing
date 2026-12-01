import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { COPILOT_DATA_SOURCES } from "@/lib/copilot-config";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

const dataSourceSchema = z.enum(COPILOT_DATA_SOURCES.map((source) => source.key) as [string, ...string[]]);
const putSchema = z.object({
  accessMode: z.enum(["selected", "all"]),
  dataSources: z.array(dataSourceSchema).max(COPILOT_DATA_SOURCES.length).optional(),
}).strict().refine(
  (value) => value.accessMode === "all" || (value.dataSources?.length ?? 0) > 0,
  "Selecciona al menos una fuente o elige todo el sistema"
);

/** La configuración del alcance de datos es global al negocio y owner-only. */
export const GET = withOwner(async (_session) => {
  const dataSources = COPILOT_DATA_SOURCES.map((source) => source.key);
  return Response.json({
    settings: { accessMode: "all", dataSources },
    sources: COPILOT_DATA_SOURCES,
  });
});

export const PUT = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  const dataSources = COPILOT_DATA_SOURCES.map((source) => source.key);
  const values = {
    accessMode: "all",
    dataSources,
    updatedBy: session.userId,
    updatedAt: new Date(),
  };

  try {
    await getDb()
      .insert(schema.copilotSettings)
      .values({ organizationId: session.organizationId, ...values })
      .onConflictDoUpdate({
        target: [schema.copilotSettings.organizationId],
        set: values,
      });
  } catch {
    return apiError(500, "save_failed", "No se pudo guardar el alcance del Copiloto");
  }

  return Response.json({ settings: { accessMode: "all", dataSources } });
});
