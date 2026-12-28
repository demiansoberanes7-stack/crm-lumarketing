import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getBranding } from "@/server/branding";
import { getExpedienteBalance, updateExpedienteBalance } from "@/server/expedientes/balance";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Mismo permiso que Contabilidad: la ganancia no la ve el asesor aunque el expediente sea suyo. */
export const GET = withPermission("finances:access", async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const [balance, branding] = await Promise.all([
    getExpedienteBalance(session.organizationId, id),
    getBranding(session.organizationId),
  ]);
  if (!balance) return apiError(404, "not_found", "Expediente no encontrado");
  return Response.json({ ...balance, currency: branding.currency });
});

const patchSchema = z.object({
  gananciaCents: z.number().int().min(0).max(100_000_000_000_000).nullable().optional(),
  status: z.enum(["abierto", "cerrado"]).optional(),
  /** Pago ya capturado en Contabilidad que es el ingreso de este cierre. */
  paymentId: z.string().trim().min(1).max(255).optional(),
}).refine((value) => value.gananciaCents !== undefined || value.status !== undefined, "Indica qué quieres cambiar.");

export const PATCH = withPermission("finances:access", async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const result = await updateExpedienteBalance(session.organizationId, id, body.data, session.userId);
  if (result === "not_found") return apiError(404, "not_found", "Expediente no encontrado");
  if (result === "sin_ganancia") return apiError(422, "sin_ganancia", "Escribe cuánto se ganó: al cerrar se registra como ingreso en Contabilidad.");
  if (result === "pago_no_disponible") return apiError(409, "payment_unavailable", "Ese pago ya no existe o ya pertenece a un expediente.");
  return Response.json({ ok: true });
});
