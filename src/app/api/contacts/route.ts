import { and, desc, eq, getTableColumns, inArray, isNull, isNotNull, lt, or, sql } from "drizzle-orm";
import { CONTACT_TYPES } from "@/lib/contact-type-labels";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { contactExists } from "@/server/auth/advisor-scope";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizeContactPhone } from "@/lib/contact-creation-validation";
import { digitsOnly, normalizeForSearch } from "@/lib/search";
import { nameOrPhoneSearch, unaccented } from "@/server/name-search";
import { createContact, removeContacts, serializeContact } from "@/server/contacts";
import { reachedUs } from "@/server/prospects";
import { ensureReadSchema } from "@/server/read-schema";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

/**
 * Búsqueda tolerante en SQL, espejo de `matchesQuery` del cliente:
 * - nombre sin acentos ni mayúsculas (`translate`, sin depender de la
 *   extensión `unaccent`, que exigiría privilegios en la BD);
 * - teléfono por DÍGITOS, para poder teclearlo como se ve ("+52 462 134…").
 */
const DEFAULT_PAGE_SIZE = 200;
const MAX_PAGE_SIZE = 200;

type ContactCursor = { updatedAt: string; id: string };

function decodeContactCursor(value: string): ContactCursor | null {
  if (!/^[A-Za-z0-9_-]{1,512}$/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [updatedAt, id] = parsed;
    if (
      typeof updatedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/.test(updatedAt) ||
      typeof id !== "string" || id.length < 1 || id.length > 255
    ) return null;
    return { updatedAt, id };
  } catch {
    return null;
  }
}

function encodeContactCursor(row: { cursorUpdatedAt: string; id: string }): string {
  return Buffer.from(JSON.stringify([row.cursorUpdatedAt, row.id])).toString("base64url");
}

export const GET = withPermission("contacts:access", async (session, req: Request) => {
  await ensureReadSchema();
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const stage = url.searchParams.get("stage")?.trim();
  const assignedUserId = url.searchParams.get("assignedUserId")?.trim();
  const contactId = url.searchParams.get("contactId")?.trim();
  const limitParam = url.searchParams.get("limit");
  const cursorParam = url.searchParams.get("cursor");
  const paginated = limitParam !== null || cursorParam !== null;
  const limit = limitParam === null ? DEFAULT_PAGE_SIZE : Number(limitParam);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    return Response.json(
      { error: { code: "invalid_limit", message: `limit debe ser un entero entre 1 y ${MAX_PAGE_SIZE}` } },
      { status: 400 }
    );
  }
  const cursor = cursorParam === null ? null : decodeContactCursor(cursorParam);
  if (cursorParam !== null && cursor === null) {
    return Response.json(
      { error: { code: "invalid_cursor", message: "El cursor de contactos no es válido." } },
      { status: 400 }
    );
  }
  // `won=1` conserva su contrato histórico, pero ahora lee la marca sticky del
  // contacto: archivar o quitar una oportunidad del Pipeline no elimina al cliente.
  const estadoParam = url.searchParams.get("estado");
  const soloClientes =
    estadoParam === "cliente" || url.searchParams.get("won") === "1";
  const soloProspectos = estadoParam === "prospecto";
  const customerStatus = ["activo", "pausado", "cerrado", "perdido"].includes(estadoParam ?? "") ? estadoParam : null;
  const includeArchived = url.searchParams.get("archived") === "true";
  const onlyDrafts = url.searchParams.get("draft") === "true";

  const db = getDb();

  const qDigits = q ? digitsOnly(q) : "";
  // El patrón viaja normalizado igual que la columna, y con los comodines de
  // LIKE escapados para que un "%" tecleado no liste todo.
  const qNormalized = q ? normalizeForSearch(q) : "";
  const qLike = qNormalized.replace(/[\\%_]/g, "\\$&");
  const normalized = unaccented;
  // El buscador de los formularios pide solo nombres y teléfonos.
  const byName = url.searchParams.get("by") === "name";
  const stageRows = stage
    ? await db.select({ id: schema.pipelineStage.id })
      .from(schema.pipelineStage)
      .where(scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.name, stage)
      ))
    : qNormalized && !byName
      ? await db.select({ id: schema.pipelineStage.id })
        .from(schema.pipelineStage)
        .where(scoped(
          schema.pipelineStage.organizationId,
          session.organizationId,
          sql`regexp_replace(${normalized(schema.pipelineStage.name)}, '[^a-z0-9]+', ' ', 'g') like ${`%${qLike}%`}`
        ))
      : [];
  const matchingStageIds = stageRows.map((row) => row.id);
  if (stage && matchingStageIds.length === 0) {
    return Response.json({ contacts: [], ...(paginated ? { nextCursor: null } : {}) });
  }
  const stageFilter = matchingStageIds.length > 0
    ? sql`EXISTS (
        SELECT 1 FROM ${schema.lead}
        WHERE ${schema.lead.organizationId} = ${session.organizationId}
          AND ${schema.lead.contactId} = ${schema.contact.id}
          AND ${schema.lead.archivedAt} IS NULL
          AND ${schema.lead.isPrimary} = true
          AND ${inArray(schema.lead.stageId, matchingStageIds)}
      )`
    : undefined;
  const statusTerms = [
    { value: "cliente", condition: isNotNull(schema.contact.customerSince) },
    { value: "prospecto", condition: isNull(schema.contact.customerSince) },
    ...(["activo", "pausado", "cerrado", "perdido"] as const).map((value) => ({
      value,
      condition: eq(schema.contact.customerStatus, value),
    })),
  ];
  const search =
    byName
      ? q ? nameOrPhoneSearch([schema.contact.name], schema.contact.phone, q) : undefined
      : q && q.length > 0
      ? or(
          sql`${normalized(schema.contact.name)} like ${`%${qLike}%`}`,
          sql`${normalized(schema.contact.notes)} like ${`%${qLike}%`}`,
          sql`${normalized(schema.contact.rfc)} like ${`%${qLike}%`}`,
          sql`${normalized(schema.contact.address)} like ${`%${qLike}%`}`,
          // Un dígito suelto barrería el directorio entero: mínimo 3.
          qDigits.length >= 3
            ? sql`regexp_replace(coalesce(${schema.contact.phone}, ''), '\\D', '', 'g')
                  like ${`%${qDigits}%`}`
            : undefined,
          ...statusTerms
            .filter((term) => qNormalized.includes(term.value))
            .map((term) => term.condition)
        )
      : undefined;

  const rows = await db
    .select({
      ...getTableColumns(schema.contact),
      // Preserve PostgreSQL microseconds; JS Date truncates them.
      cursorUpdatedAt: sql<string>`to_char(${schema.contact.updatedAt}, 'YYYY-MM-DD HH24:MI:SS.US')`,
    })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        search,
        stageFilter,
        contactId ? eq(schema.contact.id, contactId) : undefined,
        canManageTeam(session.role)
          ? (assignedUserId ? eq(schema.contact.assignedUserId, assignedUserId) : undefined)
          : eq(schema.contact.assignedUserId, session.userId),
        soloClientes ? isNotNull(schema.contact.customerSince) : undefined,
        soloProspectos ? isNull(schema.contact.customerSince) : undefined,
        // Los comentarios se atienden en la Bandeja; no son prospectos.
        (soloProspectos || byName) && !contactId ? reachedUs() : undefined,
        onlyDrafts ? eq(schema.contact.isDraft, true) : undefined,
        customerStatus ? eq(schema.contact.customerStatus, customerStatus) : undefined,
        !includeArchived && !contactId ? isNull(schema.contact.archivedAt) : undefined,
        cursor
          ? or(
              lt(schema.contact.updatedAt, sql<Date>`${cursor.updatedAt}::timestamp`),
              and(
                eq(schema.contact.updatedAt, sql<Date>`${cursor.updatedAt}::timestamp`),
                lt(schema.contact.id, cursor.id)
              )
            )
          : undefined
      )
    )
    .orderBy(desc(schema.contact.updatedAt), desc(schema.contact.id))
    .limit(limit + (paginated ? 1 : 0));

  const hasMore = paginated && rows.length > limit;
  const contacts = hasMore ? rows.slice(0, limit) : rows;
  const contactIds = contacts.map((contact) => contact.id);
  const assignedIds = [...new Set(contacts.flatMap((c) => c.assignedUserId ? [c.assignedUserId] : []))];
  const [leadStages, assignedRows] = await Promise.all([
    contactIds.length > 0
    ? db
      .select({
        contactId: schema.lead.contactId,
        stageName: schema.pipelineStage.name,
        priority: schema.lead.priority,
        amountCents: schema.lead.amountCents,
      })
      .from(schema.lead)
      .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
      .where(scoped(
        schema.lead.organizationId,
        session.organizationId,
        isNull(schema.lead.archivedAt),
        eq(schema.lead.isPrimary, true),
        inArray(schema.lead.contactId, contactIds)
      ))
    : [],
    assignedIds.length
    ? db.select({ userId: schema.member.userId, name: schema.user.name })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(and(
        scoped(schema.member.organizationId, session.organizationId),
        inArray(schema.member.userId, assignedIds)
      ))
    : [],
  ]);
  const stageByContact = new Map(leadStages.map((row) => [row.contactId, row.stageName]));
  const priorityByContact = new Map(leadStages.map((row) => [row.contactId, row.priority]));
  const amountByContact = new Map(leadStages.map((row) => [row.contactId, row.amountCents]));
  const assignedNames = new Map(assignedRows.map((row) => [row.userId, row.name]));
  const serializedContacts = contacts.map((c) =>
    serializeContact(
      c,
      stageByContact.get(c.id) ?? null,
      (priorityByContact.get(c.id) ?? null) as "alta" | "media" | "baja" | null,
      amountByContact.get(c.id) ?? null,
      c.assignedUserId ? assignedNames.get(c.assignedUserId) ?? null : null
    )
  );
  const nextCursor = hasMore && contacts.length > 0
    ? encodeContactCursor(contacts[contacts.length - 1]!)
    : null;
  return Response.json({ contacts: serializedContacts, ...(paginated ? { nextCursor } : {}) });
});

const createSchema = z.object({
  name: z.string().trim().max(120).optional(),
  /**
   * EXIGE código de país. Un número local crearía un contacto que jamás casaría
   * con los mensajes entrantes —Meta siempre manda la identidad completa— y el
   * dueño acabaría con dos fichas de la misma persona. No se asume un país:
   * diez dígitos son válidos en varios, y asumir mal produce un número
   * silenciosamente equivocado.
   */
  phone: z.string().trim().transform(normalizeContactPhone).optional(),
  notes: z.string().max(4000).optional(),
  source: z
     .enum(["anuncio", "organico", "referido", "conocido", "compra", "landing", "otro"])
    .optional(),
  /** Alta desde la cartera Clientes: se conserva aunque su lead se archive. */
  isCustomer: z.boolean().optional(),
  /** Tipo de contacto (etiqueta editable): define el pipeline de su oportunidad. */
  tipo: z.enum(CONTACT_TYPES).optional(),
  /** Guarda una ficha incompleta sin teléfono ni lead; se completa desde Clientes. */
  draft: z.boolean().optional(),
  /** El formulario que lo pide abrirá su propia oportunidad («Agregar venta»). */
  skipLead: z.boolean().optional(),
  /** Cómo se contactó; el detalle (la red) lo resuelve `normalizeMedium`. */
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  /** Etapa inicial del lead; si no viene, la primera abierta del tablero. */
  stageId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
}).superRefine((body, ctx) => {
  if (!body.draft && !body.name) {
    ctx.addIssue({ code: "custom", path: ["name"], message: "Captura el nombre del cliente." });
  }
});

export const POST = withPermission("contacts:access", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  if (
    !canManageTeam(session.role) &&
    body.data.assignedUserId != null &&
    body.data.assignedUserId !== session.userId
  ) {
    return Response.json(
      { error: { code: "forbidden", message: "No puedes asignar clientes a otro asesor." } },
      { status: 403 }
    );
  }

  // Toda la alta (lead + webhook + normalización) vive en el servicio para que
  // la UI y el MCP creen contactos idénticos; aquí solo se traduce a HTTP.
  const { draft, tipo, ...contactInput } = body.data;
  const result = await createContact({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    ...contactInput,
    assignedUserId: canManageTeam(session.role)
      ? contactInput.assignedUserId
      : session.userId,
    phone: contactInput.phone ?? "",
    contactType: tipo,
    isDraft: draft,
    countsForPlan: true,
  });
  if (!result.ok) {
    const status = result.code === "duplicate" ? 409 : 422;
    // El teléfono puede ser de la cartera de otro asesor: se avisa sin decir de quién es.
    if (result.contact && !(await contactExists(session, result.contact.id))) {
      return apiError(status, result.code, "Ese teléfono ya está registrado con otra persona del equipo. Pide a administración que te asigne el contacto.");
    }
    return Response.json(
      {
        error: { code: result.code, message: result.message },
        ...(result.contact ? { contact: result.contact } : {}),
      },
      { status }
    );
  }
  return Response.json(
      { contact: result.contact, lead: result.lead, draft: Boolean(result.draft) },
    { status: 201 }
  );
});

const removeSchema = z.object({ ids: z.array(z.string().min(1).max(255)).min(1).max(200) }).strict();

/** Quita varios de la lista a la vez. Como con uno: se archivan y su conversación se conserva. */
export const DELETE = withPermission("contacts:access", async (session, req: Request) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede eliminar prospectos.");
  const body = await parseBody(req, removeSchema);
  if (!body.ok) return body.response;
  return Response.json({ removed: await removeContacts(session.organizationId, body.data.ids) });
});
