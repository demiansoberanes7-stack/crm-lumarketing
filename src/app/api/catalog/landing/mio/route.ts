import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { landingWhatsapp } from "@/lib/inventory-landing";
import { saveMyLandingWhatsapp } from "@/server/catalog/landing-metrics";

export const dynamic = "force-dynamic";

const schema = z.object({
  /** Vacío vuelve al número del negocio. */
  whatsapp: z.string().trim().max(32).refine((value) => !value || landingWhatsapp(value), "Escribe el número con 10 dígitos, o con + y la lada del país.").transform(landingWhatsapp),
}).strict();

/** El WhatsApp de quien comparte. Cada persona cambia solo el suyo. */
export const PATCH = withAuth(async (session, req: Request) => {
  if (session.visiting) return apiError(403, "visiting", "Estás de visita en este negocio.");
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  return Response.json(await saveMyLandingWhatsapp(session.organizationId, session.userId, body.data.whatsapp));
});
