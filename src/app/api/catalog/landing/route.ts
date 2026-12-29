import { z } from "zod";
import { parseBody, withAdmin } from "@/lib/api";
import { landingWhatsapp, measurementId } from "@/lib/inventory-landing";
import { myLandingLink } from "@/server/catalog/landing-metrics";
import { getInventoryLanding, saveInventoryLanding } from "@/server/catalog/inventory-landing";

export const dynamic = "force-dynamic";

const schema = z.object({
  enabled: z.boolean().optional(),
  submissions: z.boolean().optional(),
  recruits: z.boolean().optional(),
  /** Vacío quita el botón de WhatsApp. */
  whatsapp: z.string().trim().max(32)
    .refine((value) => !value || landingWhatsapp(value), "Escribe el número con 10 dígitos, o con + y la lada del país.")
    .transform(landingWhatsapp).optional(),
  /** Vacío deja de medir. */
  analyticsId: z.string().trim().max(32)
    .refine((value) => !value || measurementId(value), "Copia el ID de medición tal como sale en Google Analytics. Empieza con G-.")
    .transform(measurementId).optional(),
}).refine((value) => Object.values(value).some((item) => item !== undefined), "Falta qué cambiar");

/** Enciende o apaga la landing del inventario, si recibe propiedades del público y a qué WhatsApp escriben. */
export const PATCH = withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  await saveInventoryLanding(session.organizationId, body.data);
  const landing = await getInventoryLanding(session.organizationId);
  return Response.json({ ...landing, mine: landing.enabled && !session.visiting ? await myLandingLink(session.organizationId, session.userId) : null });
});
