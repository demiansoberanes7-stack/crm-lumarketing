import { z } from "zod";
import { eq } from "drizzle-orm";
import { apiError, parseBody } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { authorizeLumarkConnect } from "@/server/lumark-connect/authorize";
import { createLumarkConnectContact, lumarkLeadRequestEventId } from "@/server/lumark-connect/service";
import { findPublishableProduct } from "@/server/connect/inventory";
import { ensureBusinessEventOutboxSchema } from "@/lib/events/business";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  name: z.string().min(1).max(255),
  phone: z.string().trim().regex(/^[+\d().\s-]{7,20}$/).optional().nullable(),
  email: z.string().email().max(255).optional().nullable(),
  message: z.string().min(1).max(2000),
  propertyId: z.string().min(1).max(255),
  creditType: z.string().max(50).optional(),
  budget: z.string().max(255).optional(),
  zoneOfInterest: z.string().max(255).optional(),
  attribution: z.record(z.string().max(40), z.string().max(300)).optional(),
  privacyConsent: z.literal(true),
  idempotencyKey: z.string().min(16).max(128),
  website: z.string().max(0).optional(),
  formStartedAt: z.number().int().positive(),
});

/** POST /api/lumark-connect/v1/contacts */
export async function POST(req: Request): Promise<Response> {
  const ctx = await authorizeLumarkConnect(req, "lead.create");
  if (ctx instanceof Response) return ctx;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  if (!body.data.phone?.trim() && !body.data.email?.trim()) {
    return apiError(422, "contact_method_required", "Indica un teléfono o correo electrónico.");
  }
  if (Date.now() - body.data.formStartedAt < 1500) {
    return apiError(422, "invalid_submission", "No se pudo validar el formulario.");
  }
  if (!ctx.permissions.has("property.read")) {
    return apiError(403, "forbidden", "El acceso a fichas no está concedido para esta integración.");
  }
  await ensureBusinessEventOutboxSchema();
  const eventId = lumarkLeadRequestEventId(ctx.integrationId, body.data.idempotencyKey);
  const prior = await getDb().select({ eventId: schema.businessEventOutbox.eventId })
    .from(schema.businessEventOutbox).where(eq(schema.businessEventOutbox.eventId, eventId)).limit(1);
  if (prior.length) return Response.json({ ok: true, duplicate: true, message: "Recibimos tu solicitud." });
  const integrationRows = await getDb().select().from(schema.connectIntegration).where(
    scoped(schema.connectIntegration.organizationId, ctx.organizationId, eq(schema.connectIntegration.id, ctx.integrationId))
  ).limit(1);
  const integration = integrationRows[0];
  if (!integration) return apiError(401, "invalid_integration", "Integración no disponible.");
  const property = await findPublishableProduct(ctx, integration, body.data.propertyId);
  if (!property) return apiError(404, "property_unavailable", "La propiedad ya no está disponible para esta integración.");
  try {
    await createLumarkConnectContact(ctx, {
      name: body.data.name,
      phone: body.data.phone,
      email: body.data.email,
      message: body.data.message,
      propertyId: body.data.propertyId,
      creditType: body.data.creditType,
      budget: body.data.budget,
      zoneOfInterest: body.data.zoneOfInterest,
      attribution: body.data.attribution,
      privacyConsent: true,
      idempotencyKey: body.data.idempotencyKey,
    }, integration, property);
    return Response.json({ ok: true, message: "Gracias. Recibimos tu solicitud y el equipo se pondrá en contacto contigo." }, { status: 201 });
  } catch {
    return apiError(500, "internal", "Error interno");
  }
}
