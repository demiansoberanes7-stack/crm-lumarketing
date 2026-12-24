import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { expedienteExists, linkExpense, listUnlinkedExpenses, unlinkExpense } from "@/server/expedientes/balance";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** GET — gastos de Contabilidad que se pueden sumar a este expediente. */
export const GET = withPermission("expenses:access", async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  if (!(await expedienteExists(session.organizationId, id))) return apiError(404, "not_found", "Expediente no encontrado");
  return Response.json({ gastos: await listUnlinkedExpenses(session.organizationId) });
});

const linkSchema = z.object({ expenseId: z.string().trim().min(1).max(255) });

export const POST = withPermission("expenses:access", async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, linkSchema);
  if (!body.ok) return body.response;
  if (!(await expedienteExists(session.organizationId, id))) return apiError(404, "not_found", "Expediente no encontrado");
  if (!(await linkExpense(session.organizationId, id, body.data.expenseId))) {
    return apiError(409, "expense_unavailable", "Ese gasto ya no existe o ya pertenece a un expediente.");
  }
  return Response.json({ ok: true });
});

/** DELETE — lo quita de este balance; el gasto se conserva en Contabilidad. */
export const DELETE = withPermission("expenses:access", async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const expenseId = new URL(req.url).searchParams.get("expenseId")?.trim();
  if (!expenseId) return apiError(422, "missing_expense_id", "Indica el gasto que quieres quitar.");
  if (!(await unlinkExpense(session.organizationId, id, expenseId))) {
    return apiError(404, "not_found", "Ese gasto no está en este expediente.");
  }
  return Response.json({ ok: true });
});
