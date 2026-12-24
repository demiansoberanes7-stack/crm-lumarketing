import { z } from "zod";
import { apiError, withAuth } from "@/lib/api";
import { SEGMENT_ENTITIES, SEGMENT_FIELDS, SEGMENT_OPERATORS } from "@/lib/segments";
import { deleteSegment, saveSegment } from "@/server/segments/service";

export const dynamic = "force-dynamic";

const FORBIDDEN = "Solo quien guardó el segmento o administración puede cambiarlo.";

const ruleSchema = z.object({
  id: z.string().min(1).max(64),
  field: z.enum(SEGMENT_FIELDS),
  operator: z.enum(SEGMENT_OPERATORS),
  value: z.union([z.string().max(200), z.number(), z.boolean(), z.null()]).optional(),
});

const definitionSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(120),
  entity: z.enum(SEGMENT_ENTITIES),
  match: z.enum(["all", "any"]).default("all"),
  rules: z.array(ruleSchema).max(30).default([]),
});

export const PUT = withAuth(async (session, req: Request) => {
  const body = await definitionSchema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_body", "Definición de segmento inválida");
  const segment = await saveSegment(session.organizationId, body.data, session);
  if (segment === "forbidden") return apiError(403, "forbidden", FORBIDDEN);
  if (segment === "limit") return apiError(409, "segment_limit", "Ya tienes 50 segmentos guardados. Borra uno para guardar otro.");
  return Response.json({ segment });
});

export const DELETE = withAuth(async (session, req: Request) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return apiError(422, "invalid_body", "Falta el id");
  if (!(await deleteSegment(session.organizationId, id, session))) return apiError(403, "forbidden", FORBIDDEN);
  return Response.json({ ok: true });
});
