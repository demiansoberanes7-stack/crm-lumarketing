import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizeLeadPhone } from "@/lib/global-channel/lead";
import { requestClientKey } from "@/lib/http/body";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { resolveAdvisorCatalog } from "@/server/advisor-catalog/resolve";
import { upsertFicha } from "@/server/bot/ficha";
import { ensureConsentSchema } from "@/server/consents/schema";
import { createContact } from "@/server/contacts";
import { createLeadForContact } from "@/server/inbox/lead-activity";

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
  // La IP solo cuenta si la entrega un proxy de confianza: `x-forwarded-for` lo
  // escribe quien llama y cambiarlo bastaba para saltarse el límite.
  const ip = requestClientKey(req);
  const limits = [
    { key: `advisor-landing-lead:${org}:${slug}`, max: 40 },
    ...(ip === "unknown" ? [] : [{ key: `advisor-landing-lead:${org}:ip:${ip}`, max: 8 }]),
  ];
  for (const { key, max } of limits) {
    const rate = await checkDistributedRateLimit(key, { windowMs: 10 * 60 * 1000, max });
    if (!rate.allowed) return apiError(429, "rate_limited", "Ya recibimos varias solicitudes. Espera unos minutos e intenta de nuevo.");
  }

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const catalog = await resolveAdvisorCatalog({ organizationId: org, slug, mode: "public" });
  if (!catalog.ok) return apiError(catalog.status, catalog.code, catalog.message);

  const advisor = catalog.snapshot.advisor;
  const notes = [
    `Solicitud recibida desde la web de ${advisor.displayName}.`,
    `Nombre: ${body.data.nombre}`,
    `Correo: ${body.data.correo}`,
    `Tipo de crédito: ${body.data.tipoCredito}`,
    `Presupuesto estimado: ${body.data.presupuesto}`,
    `Zona de interés: ${body.data.zonaInteres}`,
    "Aceptó que el asesor lo contacte sobre esta solicitud.",
  ].join("\n");
  // Con lada internacional, quien después escribe por WhatsApp es el mismo
  // prospecto. Una ficha antigua guardada sin lada se sigue reconociendo.
  const digits = body.data.telefono.replace(/\D/g, "");
  const [saved] = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, org, eq(schema.contact.channel, "whatsapp"), eq(schema.contact.waIdentity, digits)))
    .limit(1);
  const created = await createContact({
    organizationId: org,
    actorUserId: advisor.id,
    assignedUserId: advisor.id,
    name: body.data.nombre,
    phone: saved ? digits : normalizeLeadPhone(body.data.telefono),
    source: "landing",
    medium: "sitio_web",
  });
  if (!created.ok && !(created.code === "duplicate" && created.contact)) {
    return apiError(422, created.code, created.message);
  }
  const contactId = created.contact!.id;
  const db = getDb();
  if (created.ok) {
    await upsertFicha({
      organizationId: org,
      contactId,
      ficha: {
        email: body.data.correo.toLowerCase(),
        tipo_credito: body.data.tipoCredito,
        presupuesto: body.data.presupuesto,
        zona_interes: body.data.zonaInteres,
      },
    });
  } else {
    // Quien ya es cliente también está pidiendo atención: se reabre su
    // oportunidad. Sus datos no se tocan, el formulario es público.
    await db
      .update(schema.contact)
      .set({ archivedAt: null, updatedAt: new Date() })
      .where(scoped(schema.contact.organizationId, org, eq(schema.contact.id, contactId)));
    await createLeadForContact({ organizationId: org, contactId, source: "sistema", actorUserId: null, at: new Date() });
  }
  await db.insert(schema.contactNote).values({
    id: newId("contactNote"),
    organizationId: org,
    contactId,
    body: notes,
    source: "web",
    createdBy: null,
  });
  // Permiso para responder a su solicitud; no es el de mensajes de marketing.
  await ensureConsentSchema();
  await db.insert(schema.contactConsentEvent).values({
    id: newId("contactConsentEvent"),
    organizationId: org,
    contactId,
    consent: "contacto_solicitud",
    action: "granted",
    source: `Formulario web de ${advisor.displayName}`.slice(0, 120),
    recordedBy: null,
  });
  return Response.json({
    ok: true,
    message: "Gracias. Tu solicitud quedó registrada y el asesor te contactará.",
  }, { status: 201 });
};
