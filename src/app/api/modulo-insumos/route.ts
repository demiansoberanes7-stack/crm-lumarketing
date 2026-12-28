import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { createModuloInsumo, listModuloInsumos } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { notifySoon } from "@/server/notifications/events";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, request: Request) => {
  await ensureModuloInsumosSchema();
  const query = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json({ insumos: await listModuloInsumos(session.organizationId, query) });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(255),
  unit: z.string().trim().min(1).max(16),
  unitPriceCents: z.number().int().min(0).max(100_000_000).nullable(),
  minimumQuantity: z.number().finite().min(0).max(1_000_000).nullable(),
  openingQuantity: z.number().finite().min(0).max(1_000_000).nullable(),
});

export const POST = withAuth(async (session, request: Request) => {
  await ensureModuloInsumosSchema();
  const body = await parseBody(request, createSchema);
  if (!body.ok) return body.response;
  try {
    const insumo = await createModuloInsumo({
      organizationId: session.organizationId,
      userId: session.userId,
      ...body.data,
    });
    notifySoon(session.organizationId, "supply.low");
    notifySoon(session.organizationId, "supply.out");
    return Response.json({ ok: true, insumo }, { status: 201 });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
