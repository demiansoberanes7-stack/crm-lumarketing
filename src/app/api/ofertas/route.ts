import { z } from "zod";
import { apiError, withAuth } from "@/lib/api";
import { createPropertyOffer, listPropertyOffers } from "@/server/offers/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  return Response.json({ offers: await listPropertyOffers(session.organizationId) });
});

const createSchema = z.object({
  contactId: z.string().trim().min(1).max(255),
  propertyId: z.string().trim().min(1).max(255),
  advisorUserId: z.string().trim().min(1).max(255).nullable().optional(),
  amountCents: z.number().int().positive().nullable().optional(),
  message: z.string().trim().max(4000).nullable().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await createSchema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_offer", "Revisa cliente, propiedad y monto de la oferta.");
  try {
    const offer = await createPropertyOffer({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      ...body.data,
    });
    return Response.json({ ok: true, ...offer }, { status: 201 });
  } catch (error) {
    return apiError(422, "invalid_offer", error instanceof Error ? error.message : "No se pudo crear la oferta.");
  }
});
