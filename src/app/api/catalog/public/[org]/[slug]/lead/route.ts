import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { resolveAdvisorCatalog } from "@/server/advisor-catalog/resolve";
import { createContact } from "@/server/contacts";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ org: string; slug: string }> };

const bodySchema = z.object({
  nombre: z.string().trim().min(2).max(120),
  telefono: z.string().trim().min(7).max(40),
  correo: z.email().max(255),
  tipoCredito: z.string().trim().min(1).max(80),
  presupuesto: z.string().trim().min(1).max(80),
  zonaInteres: z.string().trim().min(2).max(255),
  consentimiento: z.literal("true"),
});

export const POST = async (req: Request, context: Params) => {
  const { org, slug } = await context.params;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || req.headers.get("x-real-ip") || "unknown";
  const rate = await checkDistributedRateLimit(`advisor-landing-lead:${org}:${ip}`, {
    windowMs: 10 * 60 * 1000,
    max: 8,
  });
  if (!rate.allowed) return apiError(429, "rate_limited", "Ya recibimos varias solicitudes. Espera unos minutos e intenta de nuevo.");

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const catalog = await resolveAdvisorCatalog({ organizationId: org, slug, mode: "public" });
  if (!catalog.ok) return apiError(catalog.status, catalog.code, catalog.message);

  const advisor = catalog.snapshot.advisor;
  const notes = [
    `Solicitud recibida desde la web de ${advisor.displayName}.`,
    `Correo: ${body.data.correo}`,
    `Tipo de crédito: ${body.data.tipoCredito}`,
    `Presupuesto estimado: ${body.data.presupuesto}`,
    `Zona de interés: ${body.data.zonaInteres}`,
  ].join("\n");
  const created = await createContact({
    organizationId: org,
    actorUserId: advisor.id,
    assignedUserId: advisor.id,
    name: body.data.nombre,
    phone: body.data.telefono,
    notes,
    source: "landing",
    medium: "sitio_web",
  });
  if (!created.ok) {
    const status = created.code === "duplicate" ? 409 : created.code === "no_stage" || created.code === "pipeline" ? 422 : 422;
    return apiError(status, created.code, created.message);
  }
  return Response.json({
    ok: true,
    contactId: created.contact.id,
    message: "Gracias. Tu solicitud quedó registrada y el asesor te contactará.",
  }, { status: 201 });
};
