import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import {
  availableModuloProducts,
  importModuloInstruction,
  listModuloInstructives,
  listModuloMaterialsForEditor,
} from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  await ensureModuloInsumosSchema();
  const [instructivos, productos, materiales] = await Promise.all([
    listModuloInstructives(session.organizationId),
    availableModuloProducts(session.organizationId),
    listModuloMaterialsForEditor(session.organizationId),
  ]);
  return Response.json({ instructivos, productos, materiales });
});

const createSchema = z.object({ productId: z.string().min(1).max(255) });

/** Importa una copia versionada de la receta, sin hacer PUT sobre product_cost_line. */
export const POST = withAuth(async (session, request: Request) => {
  await ensureModuloInsumosSchema();
  const body = await parseBody(request, createSchema);
  if (!body.ok) return body.response;
  try {
    const instructivo = await importModuloInstruction(session.organizationId, body.data.productId);
    return Response.json({ ok: true, instructivo }, { status: 201 });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
