import { apiError, withPermission } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { WORD_TEMPLATE_MAX_BYTES } from "@/lib/contract-word";
import { deleteWordTemplate, listWordTemplates, saveWordTemplate, WordTemplateError } from "@/server/contratos/word-templates";

export const dynamic = "force-dynamic";

const forbidden = () => apiError(403, "forbidden", "Solo administración puede cargar o eliminar contratos.");
const tooLarge = () => apiError(413, "file_too_large", "El archivo pasa de 5 MB. Quita imágenes grandes y vuelve a guardarlo.");

/** Quien hace contratos puede usar las plantillas; solo administración las cambia. */
export const GET = withPermission("contratos:access", async (session) =>
  Response.json({ templates: await listWordTemplates(session.organizationId) }, { headers: { "cache-control": "no-store" } }));

export const POST = withPermission("contratos:access", async (session, req: Request) => {
  if (!canManageTeam(session.role)) return forbidden();
  if (Number(req.headers.get("content-length") ?? 0) > WORD_TEMPLATE_MAX_BYTES + 10_000) return tooLarge();
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return apiError(422, "file_required", "Elige un documento de Word (.docx).");
  if (!/\.docx$/i.test(file.name)) return apiError(422, "invalid_type", "Solo se aceptan documentos de Word (.docx).");
  if (file.size > WORD_TEMPLATE_MAX_BYTES) return tooLarge();
  const name = file.name.replace(/\.docx$/i, "").replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 120) || "Contrato";
  try {
    await saveWordTemplate(session.organizationId, name, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof WordTemplateError) return apiError(error.code === "limit" ? 409 : 422, error.code, error.message);
    throw error;
  }
  return Response.json({ templates: await listWordTemplates(session.organizationId) }, { status: 201 });
});

export const DELETE = withPermission("contratos:access", async (session, req: Request) => {
  if (!canManageTeam(session.role)) return forbidden();
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!(await deleteWordTemplate(session.organizationId, id))) return apiError(404, "not_found", "Ese contrato ya no existe.");
  return Response.json({ templates: await listWordTemplates(session.organizationId) });
});
