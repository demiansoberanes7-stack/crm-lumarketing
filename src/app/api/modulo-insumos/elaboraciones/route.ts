import { randomUUID } from "node:crypto";
import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { listModuloProductions, registerModuloProduction } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { notifySoon } from "@/server/notifications/events";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, request: Request) => {
  await ensureModuloInsumosSchema();
  const params = new URL(request.url).searchParams;
  const fromValue = params.get("from");
  const toValue = params.get("to");
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if ((fromValue && !datePattern.test(fromValue)) || (toValue && !datePattern.test(toValue))) {
    return Response.json({ error: { code: "invalid_date", message: "Usa fechas en formato AAAA-MM-DD." } }, { status: 422 });
  }
  const from = fromValue ? new Date(`${fromValue}T00:00:00.000Z`) : undefined;
  const to = toValue ? new Date(`${toValue}T23:59:59.999Z`) : undefined;
  if (from && to && from > to) {
    return Response.json({ error: { code: "invalid_date_range", message: "La fecha inicial debe ser anterior o igual a la final." } }, { status: 422 });
  }
  const offset = Number(params.get("offset") ?? "0");
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return Response.json({ error: { code: "invalid_offset", message: "La paginación no es válida." } }, { status: 422 });
  }
  const productId = params.get("productId")?.trim() || undefined;
  const result = await listModuloProductions({
    organizationId: session.organizationId,
    from,
    to,
    productId,
    includeArchived: params.get("archived") === "true",
    offset,
  });
  return Response.json({ ...result, nextOffset: result.hasMore ? offset + result.elaboraciones.length : null });
});

const productionSchema = z.object({
  instructionId: z.string().min(1).max(255),
  pieces: z.number().int().min(0).max(1_000_000),
  idempotencyKey: z.string().min(8).max(255).default(() => randomUUID()),
});

export const POST = withAuth(async (session, request: Request) => {
  await ensureModuloInsumosSchema();
  const body = await parseBody(request, productionSchema);
  if (!body.ok) return body.response;
  try {
    const result = await registerModuloProduction({
      organizationId: session.organizationId,
      userId: session.userId,
      ...body.data,
    });
    notifySoon(session.organizationId, "supply.low");
    notifySoon(session.organizationId, "supply.out");
    notifySoon(session.organizationId, "production.created");
    return Response.json({ ok: true, ...result }, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
