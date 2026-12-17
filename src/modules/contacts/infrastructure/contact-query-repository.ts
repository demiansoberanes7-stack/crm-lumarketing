import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type AnyColumn,
} from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { digitsOnly, normalizeForSearch } from "@/lib/search";
import { ensurePipelineSchema } from "@/modules/leads/public";
import { toContactRecord, type ContactRecord } from "./contact-read-repository";

/** Búsqueda tolerante en SQL, espejo de `matchesQuery` del cliente. */
const UNACCENT_FROM = "áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ";
const UNACCENT_TO = "aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC";

export type ContactListFilters = {
  q?: string;
  stage?: string;
  assignedUserId?: string;
  contactId?: string;
  soloClientes?: boolean;
  soloProspectos?: boolean;
  customerStatus?: string | null;
  onlyDrafts?: boolean;
  includeArchived?: boolean;
  readScope: { mode: "all" } | { mode: "assigned"; userId: string };
};

export type ContactListResult = {
  contacts: ContactRecord[];
  stageByContact: Map<string, string>;
  priorityByContact: Map<string, "alta" | "media" | "baja" | null>;
  amountByContact: Map<string, number | null>;
  assignedNames: Map<string, string>;
};

/**
 * Consultas de listado/exportación. Toda query pasa por `scoped()` con la
 * empresa del contexto; el handler solo traduce HTTP.
 */
export async function searchContacts(
  organizationId: string,
  filters: ContactListFilters
): Promise<ContactListResult> {
  const db = getDb();
  const { q, stage, assignedUserId, contactId, readScope } = filters;

  const leadStages = await db
    .select({
      contactId: schema.lead.contactId,
      isPrimary: schema.lead.isPrimary,
      stageName: schema.pipelineStage.name,
      stageKind: schema.pipelineStage.kind,
      priority: schema.lead.priority,
      amountCents: schema.lead.amountCents,
    })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      eq(schema.pipelineStage.id, schema.lead.stageId)
    )
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        isNull(schema.lead.archivedAt),
        eq(schema.lead.isPrimary, true)
      )
    );
  const stageByContact = new Map(leadStages.map((r) => [r.contactId, r.stageName]));
  const priorityByContact = new Map(
    leadStages.map((r) => [r.contactId, r.priority as "alta" | "media" | "baja" | null])
  );
  const amountByContact = new Map(leadStages.map((r) => [r.contactId, r.amountCents]));

  const qDigits = q ? digitsOnly(q) : "";
  const qNormalized = q ? normalizeForSearch(q) : "";
  const qLike = qNormalized.replace(/[\\%_]/g, "\\$&");
  const normalized = (column: AnyColumn) =>
    sql`lower(translate(${column}, ${UNACCENT_FROM}, ${UNACCENT_TO}))`;
  const statusTerms = [
    { value: "cliente", condition: isNotNull(schema.contact.customerSince) },
    { value: "prospecto", condition: isNull(schema.contact.customerSince) },
    ...(["activo", "pausado", "cerrado", "perdido"] as const).map((value) => ({
      value,
      condition: eq(schema.contact.customerStatus, value),
    })),
  ];
  const search =
    q && q.length > 0
      ? or(
          sql`${normalized(schema.contact.name)} like ${`%${qLike}%`}`,
          sql`${normalized(schema.contact.notes)} like ${`%${qLike}%`}`,
          sql`${normalized(schema.contact.rfc)} like ${`%${qLike}%`}`,
          sql`${normalized(schema.contact.address)} like ${`%${qLike}%`}`,
          qDigits.length >= 3
            ? sql`regexp_replace(coalesce(${schema.contact.phone}, ''), '\\D', '', 'g')
                  like ${`%${qDigits}%`}`
            : undefined,
          ...statusTerms
            .filter((term) => qNormalized.includes(term.value))
            .map((term) => term.condition)
        )
      : undefined;

  const explicitStageIds = stage
    ? leadStages.filter((r) => r.stageName === stage).map((r) => r.contactId)
    : null;
  const textStageIds = !stage && qNormalized
    ? leadStages
        .filter((r) => normalizeForSearch(r.stageName ?? "").includes(qNormalized))
        .map((r) => r.contactId)
    : [];
  const stageContactIds = explicitStageIds ?? (textStageIds.length > 0 ? textStageIds : null);
  if (explicitStageIds?.length === 0) {
    return {
      contacts: [],
      stageByContact,
      priorityByContact,
      amountByContact,
      assignedNames: new Map(),
    };
  }

  const rows = await db
    .select()
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        search,
        stageContactIds ? inArray(schema.contact.id, stageContactIds) : undefined,
        contactId ? eq(schema.contact.id, contactId) : undefined,
        readScope.mode === "all"
          ? (assignedUserId ? eq(schema.contact.assignedUserId, assignedUserId) : undefined)
          : eq(schema.contact.assignedUserId, readScope.userId),
        filters.soloClientes ? isNotNull(schema.contact.customerSince) : undefined,
        filters.soloProspectos ? isNull(schema.contact.customerSince) : undefined,
        filters.onlyDrafts ? eq(schema.contact.isDraft, true) : undefined,
        filters.customerStatus ? eq(schema.contact.customerStatus, filters.customerStatus) : undefined
      )
    )
    .orderBy(desc(schema.contact.updatedAt))
    .limit(200);

  const contacts = rows
    .filter((c) => filters.includeArchived || Boolean(contactId) || !c.archivedAt)
    .map(toContactRecord);
  const assignedIds = [...new Set(contacts.flatMap((c) => (c.assignedUserId ? [c.assignedUserId] : [])))];
  const assignedRows = assignedIds.length
    ? await db
        .select({ userId: schema.member.userId, name: schema.user.name })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .where(
          and(
            scoped(schema.member.organizationId, organizationId),
            inArray(schema.member.userId, assignedIds)
          )
        )
    : [];
  const assignedNames = new Map(assignedRows.map((row) => [row.userId, row.name]));
  return { contacts, stageByContact, priorityByContact, amountByContact, assignedNames };
}

export type ContactExportFilters = {
  q?: string;
  stage?: string;
  soloClientes?: boolean;
  includeArchived?: boolean;
};

export async function listForExport(
  organizationId: string,
  filters: ContactExportFilters
): Promise<{ contacts: ContactRecord[]; stageByContact: Map<string, string> }> {
  const db = getDb();
  const leadStages = await db
    .select({
      contactId: schema.lead.contactId,
      stageName: schema.pipelineStage.name,
      stageKind: schema.pipelineStage.kind,
      priority: schema.lead.priority,
    })
    .from(schema.lead)
    .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
    .where(scoped(schema.lead.organizationId, organizationId, isNull(schema.lead.archivedAt)));
  const stageByContact = new Map(leadStages.map((r) => [r.contactId, r.stageName]));

  const rows = await db
    .select()
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        filters.soloClientes ? isNotNull(schema.contact.customerSince) : undefined
      )
    )
    .orderBy(desc(schema.contact.updatedAt))
    .limit(10000);
  return { contacts: rows.map(toContactRecord), stageByContact };
}

/** Nombre del responsable asignado (usado por la ficha y el detalle). */
export async function findAssignedName(
  organizationId: string,
  userId: string
): Promise<string | null> {
  const rows = await getDb()
    .select({ name: schema.user.name })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(
      and(
        scoped(schema.member.organizationId, organizationId),
        eq(schema.member.userId, userId)
      )
    )
    .limit(1);
  return rows[0]?.name ?? null;
}

/** Lead principal del contacto en el pipeline pedido (para mover etapas). */
export async function findPrimaryLeadInPipeline(
  organizationId: string,
  contactId: string,
  pipeline: "clientes" | "prospectos"
): Promise<{ id: string } | null> {
  const rows = await getDb()
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
    .where(
      and(
        scoped(
          schema.lead.organizationId,
          organizationId,
          eq(schema.lead.contactId, contactId),
          eq(schema.lead.isPrimary, true)
        ),
        eq(schema.pipelineStage.pipeline, pipeline)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

/** Guardia de esquema de pipeline, necesaria antes de importar. */
export async function ensurePipelineReady(): Promise<void> {
  await ensurePipelineSchema();
}

/** Etapas del pipeline de prospectos, indexadas por nombre en minúsculas. */
export async function listStagesByName(
  organizationId: string,
  pipeline: "clientes" | "prospectos"
): Promise<{ id: string; name: string }[]> {
  return getDb()
    .select({ id: schema.pipelineStage.id, name: schema.pipelineStage.name })
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        organizationId,
        eq(schema.pipelineStage.pipeline, pipeline)
      )
    );
}

/** Alta usada por la importación CSV (sin lead ni etapa resuelta todavía). */
export async function insertImportedContact(input: {
  id: string;
  organizationId: string;
  name: string;
  phone: string;
  source: string | null;
  notes: string | null;
}): Promise<ContactRecord | null> {
  const db = getDb();
  await db
    .insert(schema.contact)
    .values({
      id: input.id,
      organizationId: input.organizationId,
      name: input.name,
      phone: input.phone,
      waIdentity: input.phone,
      notes: input.notes,
      source: input.source,
      customerSince: new Date(),
    })
    .onConflictDoNothing({
      target: [
        schema.contact.organizationId,
        schema.contact.channel,
        schema.contact.waIdentity,
      ],
    });
  const rows = await db
    .select()
    .from(schema.contact)
    .where(eq(schema.contact.id, input.id))
    .limit(1);
  const row = rows[0];
  return row ? toContactRecord(row) : null;
}
