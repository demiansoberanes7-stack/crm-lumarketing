import { z } from "zod";
import { contractDataSchema } from "@/lib/contract-client-data";
import { apiError, parseBody, withPermission } from "@/lib/api";
import {
  deleteContact,
  getContactById,
  getContactStage,
  serializeContact,
  updateContact,
} from "@/server/contacts";
import { ensureContactInPipeline } from "@/server/leads/contact-pipeline";
import { CONTACT_TYPES, CONTACT_TYPE_PIPELINES } from "@/lib/contact-type-labels";
import { getDb, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";
import { updateLead } from "@/server/leads/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withPermission("contacts:access", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const contact = await getContactById(session.organizationId, id);
  if (
    !contact ||
    (!canManageTeam(session.role) && contact.assignedUserId !== session.userId)
  ) return apiError(404, "not_found", "Contacto no encontrado");
  const stageRow = await getContactStage(session.organizationId, id);
  const [assigned] = contact.assignedUserId
    ? await getDb().select({ name: schema.user.name })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(and(
        scoped(schema.member.organizationId, session.organizationId),
        eq(schema.member.userId, contact.assignedUserId)
      )).limit(1)
    : [];
  return Response.json({
    contact: serializeContact(
      contact,
      stageRow?.stage.name ?? null,
      (stageRow?.lead.priority ?? null) as "alta" | "media" | "baja" | null,
      stageRow?.lead.amountCents ?? null,
      assigned?.name ?? null
    ),
    stage: stageRow
      ? {
          id: stageRow.stage.id,
          name: stageRow.stage.name,
          position: stageRow.stage.position,
          kind: stageRow.stage.kind,
        }
      : null,
    lead: stageRow ? { id: stageRow.lead.id } : null,
  });
});

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().max(20).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  rfc: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  birthDate: z.string().trim().max(20).nullable().optional(),
  birthPlace: z.string().trim().max(120).nullable().optional(),
  occupation: z.string().trim().max(120).nullable().optional(),
  maritalStatus: z.string().trim().max(30).nullable().optional(),
  contractData: contractDataSchema.optional(),
  archived: z.boolean().optional(),
  ficha: z.record(z.string(), z.unknown()).optional(),
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  source: z
    .enum(["anuncio", "organico", "referido", "conocido", "compra", "landing", "otro"])
    .nullable()
    .optional(),
  /** Detalle de la compra: solo tiene sentido con `source = "compra"`. */
  purchaseProduct: z.string().trim().max(255).nullable().optional(),
  purchaseDate: z
    .string()
    .max(30)
    .nullable()
    .optional()
    .refine((v) => v == null || v === "" || !Number.isNaN(Date.parse(v)), {
      message: "Fecha de compra inválida",
    }),
  purchaseAmountCents: z.number().int().nullable().optional(),
  /** Opt-in para plantillas de WhatsApp de marketing (requisito de Meta). */
  waMarketingOptIn: z.boolean().optional(),
  /** Hubo cierre: lo cuentan el Dashboard y los reportes. */
  closed: z.boolean().optional(),
  /** Módulo en el que vive. No toca su tipo ni su oportunidad. */
  estado: z.enum(["cliente", "prospecto"]).optional(),
  /** Tipo de contacto (etiqueta editable): mueve su oportunidad a ese pipeline. */
  tipo: z.enum(CONTACT_TYPES).optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
  amountCents: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  priority: z.enum(["alta", "media", "baja"]).nullable().optional(),
  customerStatus: z.enum(["activo", "pausado", "cerrado", "perdido"]).nullable().optional(),
  commissionRateBps: z.number().int().min(0).max(10000).nullable().optional(),
  isDraft: z.boolean().optional(),
  stageId: z.string().min(1).optional(),
});

export const PATCH = withPermission("contacts:access", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const current = await getContactById(session.organizationId, id);
  if (
    !current ||
    (!canManageTeam(session.role) && current.assignedUserId !== session.userId)
  ) return apiError(404, "not_found", "Contacto no encontrado");
  if (!canManageTeam(session.role) && body.data.assignedUserId !== undefined) {
    return apiError(403, "forbidden", "Solo administración puede reasignar clientes.");
  }
  if (body.data.commissionRateBps !== undefined) {
    return apiError(422, "field_retired", "La comisión se configura desde el inventario.");
  }
  if (body.data.waMarketingOptIn !== undefined) {
    return apiError(422, "consent_settings_only", "Administra este consentimiento desde Configuración.");
  }

  const { estado, tipo, stageId, ...contactPatch } = body.data;

  // Misma fuente que el MCP: identidad, ficha, compra y la nota derivada de
  // cambios en notas viven en un solo lugar (server/contacts.ts).
  const result = await updateContact({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    contactId: id,
    ...contactPatch,
    isCustomer: estado === undefined ? undefined : estado === "cliente",
    contactType: tipo,
  });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "duplicate" ? 409 : 422;
    return apiError(status, result.code, result.message);
  }

  const desiredPipeline = CONTACT_TYPE_PIPELINES[tipo ?? result.contact.tipo];
  if (tipo && !result.contact.isDraft) {
    const pipeline = await ensureContactInPipeline({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      contactId: id,
      pipeline: desiredPipeline,
    });
    if (!pipeline.ok) {
      return apiError(422, "pipeline_sync_failed", pipeline.message);
    }
  }

  if (stageId && !result.contact.isDraft) {
    const db = getDb();
    const [lead] = await db.select({ id: schema.lead.id })
      .from(schema.lead)
      .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
      .where(and(
        scoped(schema.lead.organizationId, session.organizationId,
          eq(schema.lead.contactId, id), eq(schema.lead.isPrimary, true)),
        eq(schema.pipelineStage.pipeline, desiredPipeline)
      )).limit(1);
    if (!lead) return apiError(422, "no_primary_opportunity", "El cliente no tiene una oportunidad principal en ese pipeline.");
    const moved = await updateLead({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      leadId: lead.id,
      stageId,
    });
    if (!moved.ok) {
      const status = moved.code === "not_found" ? 404 : moved.code === "invalid_stage" ? 422 : 409;
      return apiError(status, moved.code, moved.message);
    }
  }

  return Response.json({ contact: result.contact });
});

/** DELETE — quitar cliente del directorio; conserva conversaciones y mensajes */
export const DELETE = withPermission("contacts:access", async (session, _req: Request, ctx: Params) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede eliminar clientes.");
  const { id } = await ctx.params;
  const result = await deleteContact(session.organizationId, id);
  if (!result.ok) return apiError(404, result.code, result.message);
  return Response.json({ deleted: true, archived: true, historyPreserved: true });
});
