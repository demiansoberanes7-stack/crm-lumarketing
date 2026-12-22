import { and, desc, eq, inArray, isNull, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { descNullsLast } from "@/lib/db/order";
import { scoped } from "@/lib/db/tenant";
import { digitsOnly, normalizeText } from "@/lib/search";
import { createContact, serializeContact } from "@/server/contacts";
import {
  contactAccessCondition,
  isAdminRole,
  latestAssignments,
  resolveAssignmentTarget,
} from "@/server/pipeline-inmobiliario/access";
import { PipelineInmobiliarioError, validatePipelineCreation } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";

/**
 * Búsqueda tolerante en SQL, espejo de `matchesQuery` del cliente:
 * - nombre sin acentos ni mayúsculas (`translate`, sin depender de la
 *   extensión `unaccent`, que exigiría privilegios en la BD);
 * - teléfono por DÍGITOS, para poder teclearlo como se ve ("+52 462 134…").
 */
const UNACCENT_FROM = "áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ";
const UNACCENT_TO = "aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC";

export const GET = withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const stage = url.searchParams.get("stage")?.trim();
  // `won=1` conserva su contrato histórico, pero ahora lee la marca sticky del
  // contacto: archivar o quitar una oportunidad del Pipeline no elimina al cliente.
  const soloClientes = url.searchParams.get("won") === "1";
  const includeArchived = url.searchParams.get("archived") === "true";

  const db = getDb();

  // Etapa de cada contacto en una consulta aparte. Para un asesor sólo entra su
  // oportunidad asignada: tener acceso al contacto por una oportunidad no debe
  // revelar etapa, prioridad o importe de otra oportunidad de otro asesor.
  const latest = latestAssignments(db, session.organizationId);
  const ownership = isAdminRole(session.role)
    ? undefined
    : and(eq(latest.rank, 1), eq(latest.assignedUserId, session.userId));
  const leadStages = await db
    .select({
      contactId: schema.lead.contactId,
      stageName: schema.pipelineStage.name,
      stageKind: schema.pipelineStage.kind,
      priority: schema.lead.priority,
      amountCents: schema.lead.amountCents,
    })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      and(
        eq(schema.pipelineStage.id, schema.lead.stageId),
        eq(schema.pipelineStage.organizationId, session.organizationId)
      )
    )
    .leftJoin(
      latest,
      and(eq(latest.leadId, schema.lead.id), eq(latest.rank, 1))
    )
    .where(
      scoped(
        schema.lead.organizationId,
        session.organizationId,
        isNull(schema.lead.archivedAt),
        ownership
      )
    )
    .orderBy(
      desc(schema.lead.isPrimary),
      descNullsLast(schema.lead.lastActivityAt),
      desc(schema.lead.createdAt),
      desc(schema.lead.id)
    );
  const stageByContact = new Map<string, string>();
  const priorityByContact = new Map<string, "alta" | "media" | "baja" | null>();
  const amountByContact = new Map<string, number | null>();
  for (const row of leadStages) {
    if (stageByContact.has(row.contactId)) continue;
    stageByContact.set(row.contactId, row.stageName);
    priorityByContact.set(row.contactId, row.priority as "alta" | "media" | "baja" | null);
    amountByContact.set(row.contactId, row.amountCents);
  }

  const qDigits = q ? digitsOnly(q) : "";
  // El patrón viaja normalizado igual que la columna, y con los comodines de
  // LIKE escapados para que un "%" tecleado no liste todo.
  const qLike = q ? normalizeText(q).replace(/[\\%_]/g, "\\$&") : "";
  const search =
    q && q.length > 0
      ? or(
          sql`lower(translate(${schema.contact.name}, ${UNACCENT_FROM}, ${UNACCENT_TO}))
              like ${`%${qLike}%`}`,
          // Un dígito suelto barrería el directorio entero: mínimo 3.
          qDigits.length >= 3
            ? sql`regexp_replace(coalesce(${schema.contact.phone}, ''), '\\D', '', 'g')
                  like ${`%${qDigits}%`}`
            : undefined
        )
      : undefined;

  // El filtro de etapa se aplica ANTES del límite: si no, un contacto de la
  // etapa buscada podría quedar fuera por el corte de 200. Las oportunidades
  // archivadas no son etapa actual.
  const stageContactIds = stage
    ? leadStages.filter((r) => r.stageName === stage).map((r) => r.contactId)
    : null;
  if (stageContactIds?.length === 0) return Response.json({ contacts: [] });

  const rows = await db
    .select()
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        search,
        contactAccessCondition(session),
        stageContactIds ? inArray(schema.contact.id, stageContactIds) : undefined,
        soloClientes ? isNotNull(schema.contact.customerSince) : undefined
      )
    )
    .orderBy(desc(schema.contact.updatedAt))
    .limit(200);

  const contacts = rows
    .filter((c) => includeArchived || !c.archivedAt)
    .map((c) =>
      serializeContact(
        c,
        stageByContact.get(c.id) ?? null,
        (priorityByContact.get(c.id) ?? null) as "alta" | "media" | "baja" | null,
        amountByContact.get(c.id) ?? null
      )
    );
  return Response.json({ contacts });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(255).nullable().optional(),
  /**
   * EXIGE código de país. Un número local crearía un contacto que jamás casaría
   * con los mensajes entrantes —Meta siempre manda la identidad completa— y el
   * dueño acabaría con dos fichas de la misma persona. No se asume un país:
   * diez dígitos son válidos en varios, y asumir mal produce un número
   * silenciosamente equivocado.
   */
  phone: z
    .string()
    .trim()
    .regex(/^\d{7,15}$/, "Teléfono en dígitos, con código de país (ej. 5215512345678)"),
  notes: z.string().max(4000).optional(),
  source: z
    .enum(["anuncio", "organico", "referido", "conocido", "compra", "otro"])
    .optional(),
  /** Alta desde la cartera Clientes: se conserva aunque su lead se archive. */
  isCustomer: z.boolean().optional(),
  /** Cómo se contactó; el detalle (la red) lo resuelve `normalizeMedium`. */
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  /** Etapa inicial del lead; si no viene, la primera abierta del tablero. */
  stageId: z.string().min(1).max(255).optional(),
  pipelineKey: z.enum(["general", "inmobiliario"]).optional(),
  propertyId: z.string().min(1).max(255).nullable().optional(),
  advisorUserId: z.string().min(1).max(255).nullable().optional(),
  amountCents: z.number().int().min(0).max(1_000_000_000_00).nullable().optional(),
  currency: z.enum(["MXN", "USD"]).nullable().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  // Toda la alta (lead + webhook + normalización) vive en el servicio para que
  // la UI y el MCP creen contactos idénticos; aquí solo se traduce a HTTP.
  let pipeline: Awaited<ReturnType<typeof validatePipelineCreation>>;
  let advisor: Awaited<ReturnType<typeof resolveAssignmentTarget>>;
  try {
    pipeline = await validatePipelineCreation({
      organizationId: session.organizationId,
      stageId: body.data.stageId,
      pipelineKey: body.data.pipelineKey,
      propertyId: body.data.propertyId,
    });
    advisor = await resolveAssignmentTarget({
      session,
      requestedUserId: body.data.advisorUserId,
    });
  } catch (error) {
    if (error instanceof PipelineInmobiliarioError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
  if (!advisor.ok) {
    return apiError(advisor.code === "member_not_found" ? 422 : 403, advisor.code, advisor.message);
  }

  const result = await createContact({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    ...body.data,
    stageId: pipeline.stageId,
    pipelineKey: pipeline.pipelineKey,
    propertyId: pipeline.propertyId,
    assignedUserId: advisor.userId,
  });
  if (!result.ok) {
    const status = result.code === "duplicate" ? 409 : 422;
    return apiError(status, result.code, result.message);
  }
  return Response.json(
    { contact: result.contact, lead: result.lead },
    { status: 201 }
  );
});
