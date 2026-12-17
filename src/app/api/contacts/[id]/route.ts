import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { authorizeContact, authorizeResource } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";
import {
  deleteContact,
  getContactById,
  getContactDetail,
  ensureContactInPipeline,
  moveContactToStage,
  updateContact,
} from "@/modules/contacts/public";
import {
  contactUpdateStatus,
  leadMoveStatus,
} from "@/modules/contacts/presentation/contact-http";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withBusinessContext("contacts:access", async (tenant, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const detail = await getContactDetail(tenant, id);
  if (!detail) return apiError(404, "not_found", "Contacto no encontrado");
  return Response.json(detail);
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
  archived: z.boolean().optional(),
  ficha: z.record(z.string(), z.unknown()).optional(),
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  source: z
    .enum(["anuncio", "organico", "referido", "conocido", "compra", "otro"])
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
  /** Cliente activo o prospecto; define en qué pipeline cae su oportunidad. */
  estado: z.enum(["cliente", "prospecto"]).optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
  amountCents: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  priority: z.enum(["alta", "media", "baja"]).nullable().optional(),
  customerStatus: z.enum(["activo", "pausado", "cerrado", "perdido"]).nullable().optional(),
  commissionRateBps: z.number().int().min(0).max(10000).nullable().optional(),
  isDraft: z.boolean().optional(),
  stageId: z.string().min(1).optional(),
});

export const PATCH = withBusinessContext("contacts:access", async (tenant, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const current = await getContactById(tenant.organizationId, id);
  const access = authorizeContact(tenant, "update", {
    organizationId: tenant.organizationId,
    assignedUserId: current?.assignedUserId ?? null,
  });
  if (!current || !access.allowed) return apiError(404, "not_found", "Contacto no encontrado");
  if (body.data.assignedUserId !== undefined) {
    const reassignment = authorizeResource(tenant, {
      permission: "contacts:write",
      resource: { organizationId: tenant.organizationId, assignedUserId: body.data.assignedUserId },
      managersOnly: true,
      deniedMessage: "Solo administración puede reasignar clientes.",
    });
    if (!reassignment.allowed) {
      return apiError(403, "forbidden", reassignment.message);
    }
  }
  if (body.data.commissionRateBps !== undefined) {
    return apiError(422, "field_retired", "La comisión se configura desde el inventario.");
  }
  if (body.data.waMarketingOptIn !== undefined) {
    return apiError(422, "consent_settings_only", "Administra este consentimiento desde Configuración.");
  }

  const { estado, stageId, ...contactPatch } = body.data;

  // Misma fuente que el MCP: identidad, ficha, compra y la nota derivada de
  // cambios en notas viven en un solo caso de uso.
  const result = await updateContact(tenant, {
    contactId: id,
    ...contactPatch,
    isCustomer: estado === undefined ? undefined : estado === "cliente",
  });
  if (!result.ok) {
    return apiError(contactUpdateStatus(result.code), result.code, result.message);
  }

  if (estado && !result.contact.isDraft) {
    const pipeline = await ensureContactInPipeline(
      tenant,
      id,
      estado === "cliente" ? "clientes" : "prospectos"
    );
    if (!pipeline.ok) {
      return apiError(422, "pipeline_sync_failed", pipeline.message);
    }
  }

  if (stageId && !result.contact.isDraft) {
    const desiredPipeline = (estado ?? result.contact.estado) === "cliente" ? "clientes" : "prospectos";
    const moved = await moveContactToStage(tenant, id, desiredPipeline, stageId);
    if (!moved.ok) {
      return apiError(leadMoveStatus(moved.code), moved.code, moved.message);
    }
  }

  return Response.json({ contact: result.contact });
});

/** DELETE — eliminar contacto permanentemente */
export const DELETE = withBusinessContext("contacts:access", async (tenant, _req: Request, ctx: Params) => {
  const access = authorizeContact(
    tenant,
    "delete",
    { organizationId: tenant.organizationId },
    "Solo administración puede eliminar clientes."
  );
  if (!access.allowed) return apiError(403, "forbidden", access.message);
  const { id } = await ctx.params;
  const result = await deleteContact(tenant, id);
  if (!result.ok) return apiError(404, result.code, result.message);
  return Response.json({ deleted: true });
});
