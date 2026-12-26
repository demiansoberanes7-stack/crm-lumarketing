import { apiError, withAuth } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { KNOWLEDGE_MAX_BYTES, KNOWLEDGE_MAX_FILES } from "@/lib/copilot-knowledge";
import { deleteKnowledge, KnowledgeLimitError, listKnowledge, saveKnowledge } from "@/server/copilot-knowledge";

export const dynamic = "force-dynamic";

const forbidden = () => apiError(403, "forbidden", "Solo administración puede cargar conocimiento para la IA.");

export const GET = withAuth(async (session) => {
  if (!canManageTeam(session.role)) return forbidden();
  return Response.json({ documents: await listKnowledge(session.organizationId) }, { headers: { "cache-control": "no-store" } });
});

export const POST = withAuth(async (session, req: Request) => {
  if (!canManageTeam(session.role)) return forbidden();
  // El límite se revisa antes de leer el cuerpo completo.
  if (Number(req.headers.get("content-length") ?? 0) > KNOWLEDGE_MAX_BYTES + 10_000) {
    return apiError(413, "file_too_large", "El archivo pasa de 200 KB. Divídelo en varios.");
  }
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return apiError(422, "file_required", "Elige un archivo .md.");
  const name = file.name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 120);
  if (!/\.md$/i.test(name)) return apiError(422, "invalid_type", "Solo se aceptan archivos .md.");
  if (file.size > KNOWLEDGE_MAX_BYTES) return apiError(413, "file_too_large", "El archivo pasa de 200 KB. Divídelo en varios.");
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return apiError(422, "invalid_text", "El archivo no es texto. Guárdalo como .md en UTF-8.");
  }
  if (content.includes("\u0000")) return apiError(422, "invalid_text", "El archivo no es texto.");
  if (!content.trim()) return apiError(422, "empty_file", "El archivo está vacío.");
  try {
    await saveKnowledge(session.organizationId, name, content);
  } catch (error) {
    if (error instanceof KnowledgeLimitError) return apiError(409, "too_many_files", `Ya hay ${KNOWLEDGE_MAX_FILES} documentos. Elimina uno para cargar otro.`);
    throw error;
  }
  return Response.json({ documents: await listKnowledge(session.organizationId) }, { status: 201 });
});

export const DELETE = withAuth(async (session, req: Request) => {
  if (!canManageTeam(session.role)) return forbidden();
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!(await deleteKnowledge(session.organizationId, id))) return apiError(404, "not_found", "Ese documento ya no existe.");
  return Response.json({ documents: await listKnowledge(session.organizationId) });
});
