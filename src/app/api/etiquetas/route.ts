import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { createTag, listTags } from "@/server/propiedades/tags";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const tags = await listTags(session.organizationId);
  return Response.json({ tags });
});

export const POST = withAuth(async (session, req: Request) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo administrador puede crear etiquetas");
  }
  const parsed = await parseBody(
    req,
    z.object({
      name: z.string().trim().min(1).max(80),
      kind: z.enum(["comercial", "interna"]).default("comercial"),
      color: z.string().trim().min(1).max(30).default("slate"),
    })
  );
  if (!parsed.ok) return parsed.response;
  try {
    const tag = await createTag(session.organizationId, parsed.data);
    return Response.json({ tag }, { status: 201 });
  } catch (err) {
    const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
    if (code === "23505") return apiError(409, "tag_exists", "Ya existe una etiqueta con ese nombre");
    throw err;
  }
});
