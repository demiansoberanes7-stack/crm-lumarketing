import { publicMessage } from "@/lib/public-error";
import { canAccess, contactExists } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getQuote, updateQuote, archiveQuote, unarchiveQuote, deleteQuote } from "@/server/quotes/service";
import { ProjectError } from "@/server/projects/errors";

export const dynamic = "force-dynamic";

/** GET — obtener cotización con items */
export const GET = withPermission("quotes:access", async (session, _req, { params }) => {
  const { id } = await params;
  if (!(await canAccess(session, "quote", id))) return apiError(404, "not_found", "Cotización no encontrada");
  const quote = await getQuote(session.organizationId, id);
  if (!quote) return apiError(404, "not_found", "Cotización no encontrada");
  return Response.json({ quote });
});

const itemSchema = z.object({
  productId: z.string().nullable().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  unitPrice: z.number().int().min(0),
});

const patchSchema = z.object({
  contactId: z.string().nullable().optional(),
  clientPhone: z.string().max(40).nullish(),
  items: z.array(itemSchema).min(1).optional(),
  discountType: z.enum(["fixed", "percentage"]).nullable().optional(),
  discountValue: z.number().int().min(0).nullable().optional(),
  taxRate: z.number().int().min(0).max(100).optional(),
  validDays: z.number().int().min(1).max(365).optional(),
  paymentConditions: z.string().max(2000).optional(),
  paymentMethod: z.record(z.string(), z.unknown()).nullable().optional(),
  notes: z.string().max(10000).optional(),
});

/** PATCH — actualizar cotización (solo draft) */
export const PATCH = withPermission("quotes:access", async (session, req: Request, { params }) => {
  const { id } = await params;
  if (!(await canAccess(session, "quote", id))) return apiError(404, "not_found", "Cotización no encontrada");
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  if (body.data.contactId && !(await contactExists(session, body.data.contactId))) {
    return apiError(422, "invalid_contact", "El cliente no existe o no está asignado a ti.");
  }
  try {
    const input: Record<string, unknown> = {};
    if (body.data.contactId !== undefined) input.contactId = body.data.contactId;
    if (body.data.clientPhone !== undefined) input.clientPhone = body.data.clientPhone;
    if (body.data.items !== undefined)
      input.items = body.data.items.map((item) => ({
        productId: item.productId,
        name: item.name,
        description: item.description ?? undefined,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      }));
    if (body.data.discountType !== undefined) input.discountType = body.data.discountType;
    if (body.data.discountValue !== undefined) input.discountValue = body.data.discountValue;
    if (body.data.taxRate !== undefined) input.taxRate = body.data.taxRate;
    if (body.data.validDays !== undefined) input.validDays = body.data.validDays;
    if (body.data.paymentMethod !== undefined) input.paymentMethod = body.data.paymentMethod;
    if (body.data.paymentConditions !== undefined) input.paymentConditions = body.data.paymentConditions;
    if (body.data.notes !== undefined) input.notes = body.data.notes;
    await updateQuote(session.organizationId, id, input as import("@/server/quotes/service").QuoteInput);
    return Response.json({ ok: true });
  } catch (err) {
    return apiError(400, "update_failed", publicMessage(err, "No se pudo guardar la cotización."));
  }
});

const actionSchema = z.object({ action: z.enum(["archive", "unarchive", "delete"]) });

/** POST — archive / unarchive / delete a quote */
export const POST = withPermission("quotes:access", async (session, req: Request, { params }) => {
  const { id } = await params;
  if (!(await canAccess(session, "quote", id))) return apiError(404, "not_found", "Cotización no encontrada");
  const body = await parseBody(req, actionSchema);
  if (!body.ok) return body.response;

  try {
    switch (body.data.action) {
      case "archive":
        await archiveQuote(session.organizationId, id);
        break;
      case "unarchive":
        await unarchiveQuote(session.organizationId, id);
        break;
      case "delete":
        await deleteQuote(session.organizationId, id);
        break;
    }
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof ProjectError && typeof err.status === "number") {
      return apiError(err.status, "action_failed", err.message);
    }
    return apiError(400, "action_failed", publicMessage(err, "No se pudo completar la acción."));
  }
});
