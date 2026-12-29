import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { hasPermission } from "@/lib/auth/permissions";
import { canManageTeam } from "@/lib/auth/team-roles";
import { CAPTURE_CURRENCIES } from "@/lib/money-totals";
import { canAccess, contactExists } from "@/server/auth/advisor-scope";
import { ClosingError, createClosing, listClosings } from "@/server/closings/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };
const cents = z.number().int().positive().max(100_000_000_000);
const optionalId = z.string().min(1).max(255).nullable().optional();
const closingSchema = z.object({
  productId: optionalId,
  offerId: optionalId,
  quoteId: optionalId,
  advisorUserId: optionalId,
  amountCents: cents.nullable().optional(),
  currency: z.enum(CAPTURE_CURRENCIES).optional(),
  closedAt: z.string().datetime().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  earningCents: cents.nullable().optional(),
  propertyStatus: z.enum(["vendido", "rentado"]).nullable().optional(),
}).strict();

/** Los cierres vigentes de un cliente. Lo que gana el negocio solo lo ve quien lleva las cuentas. */
export const GET = withPermission("contacts:access", async (session, _req: Request, { params }: Params) => {
  const { id } = await params;
  if (!(await contactExists(session, id))) return apiError(404, "not_found", "Contacto no encontrado");
  const money = hasPermission(session.role, "charges:access");
  const closings = (await listClosings(session.organizationId, id)).map((item) => (money ? item : { ...item, earningCents: null, collectedCents: null }));
  return Response.json({ closings, canCharge: money, canAssign: canManageTeam(session.role) });
});

/** Registrar un cierre: uno por operación, con su propiedad, su asesor y su cuenta por cobrar. */
export const POST = withPermission("contacts:access", async (session, req: Request, { params }: Params) => {
  const { id } = await params;
  if (!(await contactExists(session, id))) return apiError(404, "not_found", "Contacto no encontrado");
  const body = await parseBody(req, closingSchema);
  if (!body.ok) return body.response;
  const { closedAt, ...input } = body.data;
  if (closedAt && Date.parse(closedAt) > Date.now() + 86_400_000) return apiError(422, "future_date", "La fecha del cierre no puede ser futura.");
  if (input.earningCents && !hasPermission(session.role, "charges:access")) return apiError(403, "forbidden", "Solo administración registra lo que se va a cobrar.");
  if (!canManageTeam(session.role) && input.advisorUserId && input.advisorUserId !== session.userId) return apiError(403, "forbidden", "Solo administración puede poner el cierre a otro asesor.");
  if (input.productId && !(await canAccess(session, "visibleProduct", input.productId))) return apiError(422, "invalid_property", "La propiedad ya no está en el inventario.");
  if (input.offerId && !(await canAccess(session, "offer", input.offerId))) return apiError(404, "not_found", "Oferta no encontrada.");
  if (input.quoteId && !(await canAccess(session, "quote", input.quoteId))) return apiError(404, "not_found", "Cotización no encontrada.");
  try {
    const closingId = await createClosing(session.organizationId, session.userId, { ...input, contactId: id, closedAt: closedAt ? new Date(closedAt) : undefined });
    return Response.json({ id: closingId }, { status: 201 });
  } catch (error) {
    if (error instanceof ClosingError) return apiError(error.status, error.code, error.message);
    throw error;
  }
});
