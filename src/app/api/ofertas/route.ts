import { publicMessage } from "@/lib/public-error";
import { advisorId, canAccess } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { apiError, withAuth } from "@/lib/api";
import { createPropertyOffer, listPropertyOffers } from "@/server/offers/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  return Response.json({ offers: await listPropertyOffers(session.organizationId, advisorId(session)) });
});

const createSchema = z.object({
  contactId: z.string().trim().min(1).max(255),
  propertyId: z.string().trim().min(1).max(255),
  advisorUserId: z.string().trim().min(1).max(255).nullable().optional(),
  message: z.string().trim().max(4000).nullable().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await createSchema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_offer", "Revisa cliente y propiedad de la oferta.");
  const tooLong = textOverLimit([{ label: "El mensaje", value: body.data.message, max: PDF_TEXT_LIMITS.offerMessage }]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  if (!(await canAccess(session, "contact", body.data.contactId)) || !(await canAccess(session, "visibleProduct", body.data.propertyId))) {
    return apiError(422, "invalid_offer", "Selecciona un cliente y una propiedad que tengas disponibles.");
  }
  try {
    const offer = await createPropertyOffer({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      ...body.data,
      ...(advisorId(session) ? { advisorUserId: session.userId } : {}),
    });
    return Response.json({ ok: true, ...offer }, { status: 201 });
  } catch (error) {
    return apiError(422, "invalid_offer", publicMessage(error, "No se pudo crear la oferta."));
  }
});
