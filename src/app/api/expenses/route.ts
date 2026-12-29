import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { apiError, intParam, parseBody, withPermission } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { createExpense, deleteExpense, getRecentExpenses } from "@/server/finances/service";
import { expedienteExists } from "@/server/expedientes/balance";

export const dynamic = "force-dynamic";

/** GET — gastos recientes */
export const GET = withPermission("expenses:access", async (session, req: Request) => {
  const url = new URL(req.url);
  const limit = intParam(url, "limit", { fallback: 50, min: 1, max: 200 });
  const expenses = await getRecentExpenses(session.organizationId, limit);
  return Response.json({ expenses });
});

const postSchema = z.object({
  descripcion: z.string().min(1),
  categoria: z.string().min(1),
  proveedor: z.string().nullable().optional(),
  monto: z.number().int().positive(),
  currency: z.enum(CURRENCIES).optional(),
  metodo: z.string().min(1),
  referencia: z.string().nullable().optional(),
  comprobanteUrl: z.string().nullable().optional(),
  notas: z.string().nullable().optional(),
  fecha: z.string().datetime().optional(),
  expedienteId: z.string().min(1).max(255).nullable().optional(),
});

/** POST — registrar gasto */
export const POST = withPermission("expenses:access", async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const expedienteId = body.data.expedienteId ?? undefined;
  if (expedienteId && !(await expedienteExists(session.organizationId, expedienteId))) {
    return apiError(422, "invalid_expediente", "El expediente seleccionado ya no existe.");
  }
  const tooLong = textOverLimit([
    { label: "La descripción", value: body.data.descripcion, max: PDF_TEXT_LIMITS.financeConcept },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);

  const id = await createExpense(
    session.organizationId,
    {
      descripcion: body.data.descripcion,
      categoria: body.data.categoria,
      proveedor: body.data.proveedor ?? undefined,
      monto: body.data.monto,
      currency: body.data.currency,
      metodo: body.data.metodo,
      referencia: body.data.referencia ?? undefined,
      comprobanteUrl: body.data.comprobanteUrl ?? undefined,
      notas: body.data.notas ?? undefined,
      fecha: body.data.fecha ? new Date(body.data.fecha) : undefined,
      expedienteId,
    },
    session.userId
  );

  return Response.json({ ok: true, expenseId: id }, { status: 201 });
});

/** DELETE — remove a gasto for admins, undoing any related debt-payment ledger row. */
export const DELETE = withPermission("expenses:access", async (session, req: Request) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede eliminar gastos.");
  const expenseId = new URL(req.url).searchParams.get("id")?.trim();
  if (!expenseId) return apiError(422, "missing_expense_id", "Indica el gasto que quieres eliminar.");
  const result = await deleteExpense(session.organizationId, expenseId);
  if (!result.ok) return apiError(404, result.code, result.message);
  return Response.json({ ok: true });
});
