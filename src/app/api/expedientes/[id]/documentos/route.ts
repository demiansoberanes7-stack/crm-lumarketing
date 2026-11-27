import { apiError, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { uploadExpedienteDocument, type ExpedienteDocDto } from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

export const POST = withAuth(async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const { id } = await ctx.params;

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiError(400, "invalid_form", "Se requiere multipart/form-data");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return apiError(422, "missing_file", "Falta el archivo");
  }

  const name = String(formData.get("name") || file.name || "Documento").slice(0, 255);
  const rawCategory = String(formData.get("category") || "adicional");
  const validCategories = new Set(["contrato", "identificacion", "comprobante", "escritura", "adicional"]);
  const category = (validCategories.has(rawCategory) ? rawCategory : "adicional") as ExpedienteDocDto["category"];

  const bytes = Buffer.from(await file.arrayBuffer());
  const res = await uploadExpedienteDocument(session.organizationId, session, id, {
    name,
    category,
    mimeType: file.type,
    bytes,
  });

  if (!res.ok) {
    const status = res.code === "forbidden" ? 403 : res.code === "not_found" ? 404 : 422;
    return apiError(status, res.code, res.message);
  }
  return Response.json({ ok: true, documentId: res.documentId }, { status: 201 });
});
