import { randomUUID } from "node:crypto";
import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { registerModuloProduction } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";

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
    return Response.json({ ok: true, ...result }, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
