import { asc, eq, inArray, max } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { MetaApiError } from "@/lib/meta/client";
import { isTestLead, parseFormLead } from "@/lib/meta-form-lead";
import { recordFormTouch } from "@/server/attribution/touch";
import { upsertFicha } from "@/server/bot/ficha";
import { createContact } from "@/server/contacts";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { applyRulePriority, distributeContact } from "@/server/distribution/assign";
import { queueFormLeadEvents, sendFormLeadEvents } from "@/server/meta-leads/events";
import { listForms, readFormLeads, readPageToken, type MetaForm, type MetaLead } from "@/server/meta-leads/graph";
import { getMetaAccess, getMetaLeadsConfig } from "@/server/meta-leads/settings";

/**
 * 026 — Formularios de Meta → Prospectos, y su avance de regreso.
 *
 * Se lee por barrido y no por webhook: no hay que publicar la app de Meta ni
 * configurar una dirección, y si el CRM estuvo apagado la siguiente vuelta
 * recoge lo que faltó. Primero se guarda el envío y después se da de alta el
 * contacto, así un corte a la mitad no pierde a nadie.
 */

/** Se relee una hora hacia atrás; el índice único descarta lo repetido. */
const OVERLAP_MS = 60 * 60_000;
/** Aunque el contador del formulario no cambie, se relee cada tanto. */
const FULL_READ_MS = 30 * 60_000;
const IMPORT_BATCH = 200;

export type MetaLeadsStatus = { syncedAt: string | null; readError: string | null; sendError: string | null };

const state = globalThis as typeof globalThis & {
  __metaLeadsStatus?: Map<string, MetaLeadsStatus>;
  __metaLeadsRunning?: Map<string, Promise<void>>;
  __metaLeadsForms?: Map<string, { count: number; readAt: number }>;
};
/** En memoria, como el de Meta Ads: la vuelta siguiente al arranque lo rellena. */
const statuses = (state.__metaLeadsStatus ??= new Map());
const running = (state.__metaLeadsRunning ??= new Map());
const formReads = (state.__metaLeadsForms ??= new Map());

export function getMetaLeadsStatus(organizationId: string): MetaLeadsStatus {
  return statuses.get(organizationId) ?? { syncedAt: null, readError: null, sendError: null };
}

export function resetMetaLeadsStatus(organizationId: string): void {
  statuses.delete(organizationId);
  for (const key of formReads.keys()) if (key.startsWith(`${organizationId}:`)) formReads.delete(key);
}

/** Falla en palabras del negocio. El mensaje de Meta va al final para soporte. */
export function describeMetaError(error: unknown, task: "leer" | "enviar" | "opciones"): string {
  if (!(error instanceof MetaApiError)) return "Algo falló dentro del CRM. Se vuelve a intentar solo.";
  if (error.isAuthError) return "El token de Meta venció o fue revocado. Pega uno nuevo en la tarjeta de Meta Ads.";
  if (error.status === 0 || error.status >= 500) return "Meta no respondió. Se vuelve a intentar solo.";
  if ([4, 17, 32, 613, 80004, 80005].includes(error.code ?? 0)) return "Meta pidió esperar por exceso de consultas. Se vuelve a intentar solo.";
  const hint = {
    leer: "Meta no deja leer los formularios. Revisa que el token tenga leads_retrieval, pages_show_list, pages_read_engagement, pages_manage_ads y ads_management, y que el usuario del sistema tenga la página y el acceso a clientes potenciales.",
    enviar: "Meta no aceptó el avance de los prospectos. Revisa que el token tenga ads_management y que el usuario del sistema tenga asignado el conjunto de datos.",
    opciones: "Meta no deja ver tus páginas. Revisa que el token tenga pages_show_list y que el usuario del sistema tenga asignada la página.",
  }[task];
  return `${hint} (${error.message.slice(0, 200)})`;
}

/** Una vuelta completa. Si ya hay una en curso, se espera a esa misma. */
export function syncMetaLeads(organizationId: string): Promise<void> {
  const current = running.get(organizationId);
  if (current) return current;
  const run = runSync(organizationId).finally(() => running.delete(organizationId));
  running.set(organizationId, run);
  return run;
}

async function runSync(organizationId: string): Promise<void> {
  const config = await getMetaLeadsConfig(organizationId);
  if (!config) return;
  const access = await getMetaAccess(organizationId);
  if (!access) {
    statuses.set(organizationId, { syncedAt: null, readError: "Falta la conexión de Meta Ads.", sendError: null });
    return;
  }

  let readError: string | null = null;
  let sendError: string | null = null;
  try {
    await readLeads(organizationId, access.token, config.pageId, new Date(config.since));
  } catch (error) {
    readError = describeMetaError(error, "leer");
    console.warn(`[meta-leads] lectura de ${organizationId}: ${readError}`);
  }
  // Lo ya guardado se da de alta aunque Meta no responda en esta vuelta.
  await importPending(organizationId);
  if (config.datasetId) {
    try {
      await sendFormLeadEvents(organizationId, { token: access.token, datasetId: config.datasetId });
    } catch (error) {
      sendError = describeMetaError(error, "enviar");
      console.warn(`[meta-leads] envío de ${organizationId}: ${sendError}`);
    }
  }
  statuses.set(organizationId, {
    syncedAt: readError ? getMetaLeadsStatus(organizationId).syncedAt : new Date().toISOString(),
    readError,
    sendError,
  });
}

async function readLeads(organizationId: string, token: string, pageId: string, since: Date): Promise<void> {
  const pageToken = await readPageToken(token, pageId);
  const forms = await listForms(pageToken, pageId);
  if (forms.length === 0) return;

  const latest = new Map((await getDb()
    .select({ formId: schema.metaFormLead.formId, at: max(schema.metaFormLead.submittedAt) })
    .from(schema.metaFormLead)
    .where(scoped(schema.metaFormLead.organizationId, organizationId, inArray(schema.metaFormLead.formId, forms.map((form) => form.id))))
    .groupBy(schema.metaFormLead.formId)).map((row) => [row.formId, row.at]));

  let failure: unknown = null;
  for (const form of forms) {
    const key = `${organizationId}:${form.id}`;
    const previous = formReads.get(key);
    if (form.leadsCount !== null && previous?.count === form.leadsCount && Date.now() - previous.readAt < FULL_READ_MS) continue;
    const last = latest.get(form.id);
    const from = new Date(Math.max(since.getTime(), last ? last.getTime() - OVERLAP_MS : 0));
    try {
      await readFormLeads(pageToken, form.id, from, (leads) => storeLeads(organizationId, form, leads));
      if (form.leadsCount !== null) formReads.set(key, { count: form.leadsCount, readAt: Date.now() });
    } catch (error) {
      // Un formulario que falla no detiene a los demás, pero sí se avisa.
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

async function storeLeads(organizationId: string, form: MetaForm, leads: MetaLead[]): Promise<void> {
  if (leads.length === 0) return;
  await getDb().insert(schema.metaFormLead)
    .values(leads.map((lead) => ({
      id: newId("metaFormLead"),
      organizationId,
      metaLeadId: lead.id,
      formId: form.id,
      formName: form.name?.slice(0, 255) ?? null,
      campaignId: lead.campaignId,
      campaignName: lead.campaignName?.slice(0, 255) ?? null,
      adName: lead.adName?.slice(0, 255) ?? null,
      platform: lead.platform?.slice(0, 20) ?? null,
      answers: lead.answers,
      isTest: isTestLead(lead.answers),
      submittedAt: lead.submittedAt,
    })))
    .onConflictDoNothing({ target: [schema.metaFormLead.organizationId, schema.metaFormLead.metaLeadId] });
}

type FormLeadRow = typeof schema.metaFormLead.$inferSelect;

async function importPending(organizationId: string): Promise<void> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.metaFormLead)
    .where(scoped(schema.metaFormLead.organizationId, organizationId, eq(schema.metaFormLead.status, "pending")))
    .orderBy(asc(schema.metaFormLead.submittedAt))
    .limit(IMPORT_BATCH);
  for (const row of rows) {
    const mine = scoped(schema.metaFormLead.organizationId, organizationId, eq(schema.metaFormLead.id, row.id));
    try {
      const contactId = await importLead(organizationId, row);
      // Las respuestas ya están en la nota del prospecto: aquí sobran.
      await db.update(schema.metaFormLead).set({ contactId, status: "imported", error: null, answers: null }).where(mine);
      if (!row.isTest) await queueFormLeadEvents(organizationId, contactId, "nuevo");
    } catch (error) {
      console.error(`[meta-leads] no se pudo dar de alta ${row.id}:`, error);
      await db.update(schema.metaFormLead).set({ error: (error instanceof Error ? error.message : String(error)).slice(0, 300) }).where(mine);
    }
  }
}

/** Da de alta el prospecto. Un teléfono conocido no se duplica: suma la nota y reabre su oportunidad. */
async function importLead(organizationId: string, row: FormLeadRow): Promise<string> {
  const db = getDb();
  const parsed = parseFormLead(row.answers ?? [], row);
  const network = row.platform?.toLowerCase() === "ig" ? "instagram" : "facebook";

  // Una ficha antigua pudo guardarse sin el 52.
  const identities = parsed.phone ? [parsed.phone, ...(parsed.phone.startsWith("52") ? [parsed.phone.slice(2)] : [])] : [];
  const [known] = identities.length > 0 ? await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(
      schema.contact.organizationId, organizationId,
      eq(schema.contact.channel, "whatsapp"),
      inArray(schema.contact.waIdentity, identities)
    ))
    .limit(1) : [];

  let contactId = known?.id;
  if (!contactId) {
    const created = await createContact({
      organizationId,
      actorUserId: null,
      name: parsed.name,
      phone: parsed.phone ?? undefined,
      source: "anuncio",
      medium: "red_social",
      mediumDetail: network,
      // Sin teléfono entra como borrador, para completarlo a mano.
      isDraft: !parsed.phone,
    });
    if (!created.ok) throw new Error(created.message);
    contactId = created.contact.id;
    await upsertFicha({ organizationId, contactId, ficha: parsed.ficha });
  } else {
    // El formulario es público: no cambia los datos de quien ya existe.
    await db.update(schema.contact)
      .set({ archivedAt: null, updatedAt: new Date() })
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
    await createLeadForContact({ organizationId, contactId, source: "sistema", actorUserId: null, at: new Date() });
  }
  await db.insert(schema.contactNote).values({
    id: newId("contactNote"),
    organizationId,
    contactId,
    body: parsed.note,
    source: "web",
    createdBy: null,
  });
  // Una prueba de Meta no se le carga a nadie.
  if (!row.isTest) {
    if (!known) await applyRulePriority(organizationId, contactId, parsed.ficha);
    await distributeContact(organizationId, contactId, "formularios");
  }
  await recordFormTouch({ organizationId, contactId, source: network, campaignName: row.campaignName, occurredAt: row.submittedAt });
  return contactId;
}
