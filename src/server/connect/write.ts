import { recordWebTouch } from "@/server/attribution/touch";
import { and, desc, eq, gte } from "drizzle-orm";
import { trackingSchema } from "@/lib/web-tracking";
import { z } from "zod";
import { normalizeLeadPhone } from "@/lib/global-channel/lead";
import { publicMessage } from "@/lib/public-error";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { canAccess } from "@/server/auth/advisor-scope";
import { upsertFicha } from "@/server/bot/ficha";
import { ensureConsentSchema } from "@/server/consents/schema";
import { panelModules } from "@/server/connect/panel";
import type { ConnectUserAuth } from "@/server/connect/user-auth";
import { createContact } from "@/server/contacts";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { getNavPreferences } from "@/server/nav-preferences";
import { createPropertyOffer } from "@/server/offers/service";
import { ProjectError } from "@/server/projects/errors";
import { createStandaloneTask } from "@/server/projects/tasks";
import type { ConnectAuth } from "./auth";
import { findPublishableProduct } from "./inventory";

/** WordPress manda "" en los campos vacíos: equivale a no haberlos llenado. */
const optional = (max: number, message: string) =>
  z.string().trim().max(max, message).nullish().transform((value) => value || null);
const recordId = optional(255, "Selección no válida");
const name = z.string().trim().min(2, "Escribe el nombre completo").max(120, "El nombre es demasiado largo");
const phone = z.string().trim().max(40, "Revisa el teléfono").transform(normalizeLeadPhone)
  .refine((digits) => /^\d{11,15}$/.test(digits), "Escribe un teléfono de 10 dígitos o con código de país");
const email = z.union([z.literal(""), z.email("Revisa el correo electrónico").max(255)])
  .nullish().transform((value) => value?.toLowerCase() || null);
const day = z.union([z.literal(""), z.iso.date("Revisa la fecha límite")]).nullish().transform((value) => value || null);

export const panelActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("lead"),
    name,
    phone,
    email,
    propertyId: recordId,
    assignedUserId: recordId,
    notes: optional(2000, "Las notas son demasiado largas"),
  }),
  z.object({
    action: z.literal("task"),
    title: z.string().trim().min(2, "Escribe el título de la tarea").max(255, "El título es demasiado largo"),
    description: optional(4000, "La descripción es demasiado larga"),
    assigneeId: recordId,
    priority: z.enum(["alta", "media", "baja"], "Elige una prioridad"),
    dueDate: day,
  }),
  z.object({
    action: z.literal("offer"),
    contactId: z.string().trim().min(1, "Elige un prospecto").max(255),
    propertyId: z.string().trim().min(1, "Elige una propiedad").max(255),
    message: optional(4000, "El mensaje es demasiado largo"),
  }),
]);
export type PanelAction = z.output<typeof panelActionSchema>;

export type WriteResult =
  | { ok: true; id: string }
  | { ok: false; status: number; code: string; message: string };

const fail = (status: number, code: string, message: string): WriteResult => ({ ok: false, status, code, message });

/** Las mismas reglas que las pantallas del CRM: un asesor solo crea a su nombre. */
export async function createFromPanel(user: ConnectUserAuth, input: PanelAction): Promise<WriteResult> {
  const modules = panelModules(await getNavPreferences(user.organizationId), user);
  const allowed = { lead: modules.leads, task: modules.work, offer: modules.commercial }[input.action];
  if (!allowed) return fail(403, "module_hidden", "Esta sección no está habilitada para tu usuario en el CRM.");
  if (input.action === "lead") return createPanelLead(user, input);
  if (input.action === "task") return createPanelTask(user, input);
  return createPanelOffer(user, input);
}

async function visibleProductName(user: ConnectUserAuth, productId: string): Promise<string | null> {
  if (!(await canAccess(user, "visibleProduct", productId))) return null;
  const [product] = await getDb()
    .select({ name: schema.catalogProduct.name })
    .from(schema.catalogProduct)
    .where(scoped(schema.catalogProduct.organizationId, user.organizationId, eq(schema.catalogProduct.id, productId)))
    .limit(1);
  return product?.name ?? null;
}

async function createPanelLead(
  user: ConnectUserAuth,
  input: Extract<PanelAction, { action: "lead" }>
): Promise<WriteResult> {
  const property = input.propertyId ? await visibleProductName(user, input.propertyId) : null;
  if (input.propertyId && !property) return fail(422, "property", "Esa propiedad ya no está disponible. Elige otra.");
  const created = await createContact({
    organizationId: user.organizationId,
    actorUserId: user.userId,
    assignedUserId: user.scope === "admin" ? input.assignedUserId : user.userId,
    name: input.name,
    phone: input.phone,
    source: "otro",
    medium: "sitio_web",
    countsForPlan: true,
  });
  if (!created.ok) {
    // No se dice de quién es: un asesor no debe enterarse de la cartera ajena.
    return created.code === "duplicate"
      ? fail(409, "duplicate", "Ya existe un cliente con ese teléfono en el CRM.")
      : fail(422, created.code, created.message);
  }
  const contactId = created.contact.id;
  await upsertFicha({ organizationId: user.organizationId, contactId, ficha: ficha(input.email, property) });
  const lines = [property && `Propiedad de interés: ${property}`, input.notes].filter(Boolean);
  if (lines.length) {
    await getDb().insert(schema.contactNote).values({
      id: newId("contactNote"),
      organizationId: user.organizationId,
      contactId,
      body: lines.join("\n"),
      source: "web",
      createdBy: user.userId,
    });
  }
  return { ok: true, id: contactId };
}

function ficha(emailValue: string | null, property: string | null): Record<string, string> {
  return {
    ...(emailValue ? { email: emailValue } : {}),
    ...(property ? { propiedad_interes: property } : {}),
  };
}

async function createPanelTask(
  user: ConnectUserAuth,
  input: Extract<PanelAction, { action: "task" }>
): Promise<WriteResult> {
  try {
    const id = await createStandaloneTask(user.organizationId, {
      title: input.title,
      description: input.description,
      assigneeId: user.scope === "admin" ? input.assigneeId : user.userId,
      prioridad: input.priority,
      // Al mediodía, como el resto de vencimientos: se comparan por día.
      dueDate: input.dueDate ? `${input.dueDate}T12:00:00.000Z` : null,
    });
    return { ok: true, id };
  } catch (error) {
    if (error instanceof ProjectError) return fail(422, "invalid_task", error.message);
    throw error;
  }
}

async function createPanelOffer(
  user: ConnectUserAuth,
  input: Extract<PanelAction, { action: "offer" }>
): Promise<WriteResult> {
  const allowed = await Promise.all([
    canAccess(user, "contact", input.contactId),
    canAccess(user, "visibleProduct", input.propertyId),
  ]);
  if (allowed.includes(false)) {
    return fail(422, "invalid_offer", "Selecciona un cliente y una propiedad que tengas disponibles.");
  }
  try {
    const offer = await createPropertyOffer({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      contactId: input.contactId,
      propertyId: input.propertyId,
      message: input.message,
      ...(user.scope === "admin" ? {} : { advisorUserId: user.userId }),
    });
    return { ok: true, id: offer.id };
  } catch (error) {
    return fail(422, "invalid_offer", publicMessage(error, "No se pudo crear la oferta."));
  }
}

export const siteLeadSchema = z.object({
  name,
  phone,
  email,
  propertyId: recordId,
  message: optional(2000, "El mensaje es demasiado largo"),
  assignedUserId: recordId,
  formName: optional(80, "Nombre de formulario demasiado largo"),
  consent: z.boolean().default(false),
  tracking: trackingSchema,
});
export type SiteLead = z.output<typeof siteLeadSchema>;

const REPEAT_WINDOW_MS = 10 * 60_000;

/**
 * Solicitud del formulario público. Quien escribe no está autenticado: a un
 * cliente que ya existe se le suma la nota y se reabre su oportunidad, pero sus
 * datos no cambian por saber su teléfono.
 */
export async function createSiteLead(
  auth: ConnectAuth,
  integration: typeof schema.connectIntegration.$inferSelect,
  input: SiteLead
): Promise<WriteResult> {
  const { organizationId } = auth;
  const db = getDb();
  // Una propiedad que dejó de publicarse no puede costar el prospecto.
  const found = input.propertyId ? await findPublishableProduct(auth, integration, input.propertyId) : null;
  const property = typeof found?.name === "string" ? found.name : null;
  const base = {
    organizationId,
    actorUserId: null,
    name: input.name,
    phone: input.phone,
    source: "landing" as const,
    medium: "sitio_web",
  };
  let created = await createContact({ ...base, assignedUserId: input.assignedUserId });
  // El responsable configurado ya no está en el equipo: se recibe sin asignar.
  if (!created.ok && created.code === "member") created = await createContact(base);

  if (!created.ok && !(created.code === "duplicate" && created.contact)) {
    return fail(422, created.code, created.message);
  }
  const contactId = created.contact!.id;
  const origin = input.formName ? `${integration.name} · ${input.formName}` : integration.name;
  const body = [
    `Solicitud desde el formulario web (${origin}).`,
    `Nombre: ${input.name}`,
    input.email && `Correo: ${input.email}`,
    property && `Propiedad de interés: ${property}`,
    input.message && `Mensaje: ${input.message}`,
  ].filter(Boolean).join("\n");

  if (created.ok) {
    await upsertFicha({ organizationId, contactId, ficha: ficha(input.email, property) });
  } else {
    // Doble clic o reenvío del navegador: la solicitud ya está registrada.
    const [repeated] = await db
      .select({ id: schema.contactNote.id })
      .from(schema.contactNote)
      .where(scoped(
        schema.contactNote.organizationId,
        organizationId,
        and(
          eq(schema.contactNote.contactId, contactId),
          eq(schema.contactNote.body, body),
          gte(schema.contactNote.createdAt, new Date(Date.now() - REPEAT_WINDOW_MS))
        )
      ))
      .orderBy(desc(schema.contactNote.createdAt))
      .limit(1);
    if (repeated) return { ok: true, id: contactId };
    await db
      .update(schema.contact)
      .set({ archivedAt: null, updatedAt: new Date() })
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
    await createLeadForContact({ organizationId, contactId, source: "sistema", actorUserId: null, at: new Date() });
  }
  const noteId = newId("contactNote");
  await db.insert(schema.contactNote).values({
    id: noteId,
    organizationId,
    contactId,
    body,
    source: "web",
    createdBy: null,
  });
  await recordWebTouch({ organizationId, contactId, isNew: created.ok, tracking: input.tracking, dedupeKey: `web:${noteId}` });
  if (input.consent) {
    // Permiso para responder a su solicitud; no es el de mensajes de marketing.
    await ensureConsentSchema();
    await db.insert(schema.contactConsentEvent).values({
      id: newId("contactConsentEvent"),
      organizationId,
      contactId,
      consent: "contacto_solicitud",
      action: "granted",
      source: `Formulario web de ${integration.name}`.slice(0, 120),
      recordedBy: null,
    });
  }
  return { ok: true, id: contactId };
}
