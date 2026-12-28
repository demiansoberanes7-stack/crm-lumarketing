import { z } from "zod";
import { parseBody, withAdmin, withAuth } from "@/lib/api";
import { deleteModuloInstruction, listModuloInstructives, setModuloInstructionActive, updateModuloInstruction } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export const GET = withAuth(async (session, _request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  const { id } = await params;
  const instructivo = (await listModuloInstructives(session.organizationId)).find((item) => item.id === id);
  return instructivo ? Response.json({ instructivo }) : Response.json({ error: { code: "instruction_not_found", message: "Instructivo no encontrado." } }, { status: 404 });
});

const lineSchema = z.object({
  id: z.string().max(255).optional(),
  materialId: z.string().min(1).max(255),
  quantity: z.number().finite().positive().max(1_000_000).nullable(),
  wastePercent: z.number().finite().min(0).max(100).nullable(),
});
const updateSchema = z.object({
  expectedVersion: z.number().int().positive(),
  name: z.string().trim().min(1).max(255),
  instructionsText: z.string().max(20_000),
  lines: z.array(lineSchema).max(60),
});

export const PUT = withAuth(async (session, request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  const { id } = await params;
  const body = await parseBody(request, updateSchema);
  if (!body.ok) return body.response;
  try {
    const instructivo = await updateModuloInstruction({
      organizationId: session.organizationId, instructionId: id,
      userId: session.userId, ...body.data,
    });
    return Response.json({ ok: true, instructivo });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});

const activeSchema = z.object({ active: z.boolean() });
export const PATCH = withAuth(async (session, request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  const { id } = await params;
  const body = await parseBody(request, activeSchema);
  if (!body.ok) return body.response;
  try {
    await setModuloInstructionActive(session.organizationId, id, body.data.active);
    return Response.json({ ok: true });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});

/** Borra con todas sus versiones y no se recupera: solo administración. */
export const DELETE = withAdmin(async (session, _request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  try {
    return Response.json({ ok: true, ...(await deleteModuloInstruction(session.organizationId, (await params).id)) });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
