import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import {
  assignTagToProperty,
  listTagsForProperty,
  removeTagFromProperty,
} from "@/server/propiedades/tags";

export const dynamic = "force-dynamic";

export const GET = withPermission("propiedades", "view", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const { id } = await ctx.params;
  const tags = await listTagsForProperty(session.organizationId, id, true);
  return Response.json({ tags });
});

export const POST = withPermission("propiedades", "edit", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const { id } = await ctx.params;
  const parsed = await parseBody(req, z.object({ tagId: z.string().min(1) }));
  if (!parsed.ok) return parsed.response;
  await assignTagToProperty(session.organizationId, id, parsed.data.tagId, session.userId);
  return Response.json({ ok: true }, { status: 201 });
});

export const DELETE = withPermission("propiedades", "edit", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const tagId = url.searchParams.get("tagId");
  if (!tagId) return apiError(422, "missing_tag", "Falta tagId");
  await removeTagFromProperty(session.organizationId, id, tagId);
  return Response.json({ ok: true });
});
