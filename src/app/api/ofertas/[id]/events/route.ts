import { withOwnRecord } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { addPropertyOfferEvent } from "@/server/offers/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

const eventSchema = z.object({
  kind: z.enum(["contraoferta", "aceptada", "rechazada", "nota"]),
  amountCents: z.number().int().positive().nullable().optional(),
  message: z.string().trim().max(4000).nullable().optional(),
});

export const POST = withOwnRecord("offer", "Oferta no encontrada.", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await eventSchema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_offer_event", "Evento o monto de negociación inválido.");
  const result = await addPropertyOfferEvent({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    offerId: id,
    ...body.data,
  });
  if (!result.ok) return apiError(result.code === "not_found" ? 404 : 422, result.code, result.code === "not_found" ? "Oferta no encontrada." : "La contraoferta debe tener un monto mayor a cero.");
  return Response.json({ ok: true });
});
