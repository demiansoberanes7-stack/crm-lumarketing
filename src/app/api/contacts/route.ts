import { and, desc, eq, inArray, isNull, isNotNull, or, sql, type AnyColumn } from "drizzle-orm";
import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizeContactPhone } from "@/lib/contact-creation-validation";
import { digitsOnly, normalizeForSearch } from "@/lib/search";
import { createContact, serializeContact } from "@/server/contacts";
import { ensureReadSchema } from "@/server/read-schema";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

/**
 * Búsqueda tolerante en SQL, espejo de `matchesQuery` del cliente:
 * - nombre sin acentos ni mayúsculas (`translate`, sin depender de la
 *   extensión `unaccent`, que exigiría privilegios en la BD);
 * - teléfono por DÍGITOS, para poder teclearlo como se ve ("+52 462 134…").
 */
const UNACCENT_FROM = "áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ";
const UNACCENT_TO = "aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC";

export const GET = withPermission("contacts:access", async (session, req: Request) => {
  await ensureReadSchema();
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const stage = url.searchParams.get("stage")?.trim();
  const assignedUserId = url.searchParams.get("assignedUserId")?.trim();
  const contactId = url.searchParams.get("contactId")?.trim();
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

  // Etapa de cada contacto en una consulta aparte: una subconsulta
  // correlacionada aquí choca con el `id` de `lead` ("column reference id is
  // ambiguous"), y un join duplicaría contactos con más de un lead.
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
        session.organizationId,
        isNull(schema.lead.archivedAt),
        eq(schema.lead.isPrimary, true)
      )
    );
  const stageByContact = new Map(
    leadStages.map((r) => [r.contactId, r.stageName])
  );
  const priorityByContact = new Map(
    leadStages.map((r) => [r.contactId, r.priority])
  );
  const amountByContact = new Map(
    leadStages.map((r) => [r.contactId, r.amountCents])
  );

  const qDigits = q ? digitsOnly(q) : "";
  // El patrón viaja normalizado igual que la columna, y con los comodines de
  // LIKE escapados para que un "%" tecleado no liste todo.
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

  // El filtro de etapa se aplica ANTES del límite: si no, un contacto de la
  // etapa buscada podría quedar fuera por el corte de 200. Las oportunidades
  // archivadas no son etapa actual. La misma regla sirve para buscar la etapa
  // por texto, ahora que el único filtro visible es el buscador.
  const explicitStageIds = stage
    ? leadStages.filter((r) => r.stageName === stage).map((r) => r.contactId)
    : null;
  const textStageIds = !stage && qNormalized
    ? leadStages.filter((r) => normalizeForSearch(r.stageName ?? "").includes(qNormalized)).map((r) => r.contactId)
    : [];
  const stageContactIds = explicitStageIds ?? (textStageIds.length > 0 ? textStageIds : null);
  if (explicitStageIds?.length === 0) return Response.json({ contacts: [] });

  const rows = await db
    .select()
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        search,
        stageContactIds ? inArray(schema.contact.id, stageContactIds) : undefined,
        contactId ? eq(schema.contact.id, contactId) : undefined,
        canManageTeam(session.role)
          ? (assignedUserId ? eq(schema.contact.assignedUserId, assignedUserId) : undefined)
          : eq(schema.contact.assignedUserId, session.userId),
        soloClientes ? isNotNull(schema.contact.customerSince) : undefined,
        soloProspectos ? isNull(schema.contact.customerSince) : undefined,
        onlyDrafts ? eq(schema.contact.isDraft, true) : undefined,
        customerStatus ? eq(schema.contact.customerStatus, customerStatus) : undefined
      )
    )
    .orderBy(desc(schema.contact.updatedAt))
    .limit(200);

  const contacts = rows.filter((c) => includeArchived || Boolean(contactId) || !c.archivedAt);
  const assignedIds = [...new Set(contacts.flatMap((c) => c.assignedUserId ? [c.assignedUserId] : []))];
  const assignedRows = assignedIds.length
    ? await db.select({ userId: schema.member.userId, name: schema.user.name })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(and(
        scoped(schema.member.organizationId, session.organizationId),
        inArray(schema.member.userId, assignedIds)
      ))
    : [];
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
  return Response.json({ contacts: serializedContacts });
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
    .enum(["anuncio", "organico", "referido", "conocido", "compra", "otro"])
    .optional(),
  /** Alta desde la cartera Clientes: se conserva aunque su lead se archive. */
  isCustomer: z.boolean().optional(),
  /** Guarda una ficha incompleta sin teléfono ni lead; se completa desde Clientes. */
  draft: z.boolean().optional(),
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
  const { draft, ...contactInput } = body.data;
  const result = await createContact({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    ...contactInput,
    assignedUserId: canManageTeam(session.role)
      ? contactInput.assignedUserId
      : session.userId,
    phone: contactInput.phone ?? "",
    isDraft: draft,
  });
  if (!result.ok) {
    const status = result.code === "duplicate" ? 409 : 422;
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
