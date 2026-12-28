import { withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { ADVISOR_IMAGE_MAX_BYTES as MAX_BYTES, saveAdvisorImage } from "@/server/advisor-portal/photo";
import { validateProjectMember } from "@/server/projects/members";

export const dynamic = "force-dynamic";

export const POST = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BYTES + 512 * 1024) {
    return Response.json({ error: { message: "La imagen no puede superar 5 MB." } }, { status: 413 });
  }
  const form = await req.formData();
  const file = form.get("file");
  const kind = form.get("kind");
  const userId = form.get("userId");
  if (!(file instanceof File) || (kind !== "photo" && kind !== "logo") || typeof userId !== "string" || !userId.trim()) {
    return Response.json({ error: { message: "Selecciona una foto o logotipo." } }, { status: 422 });
  }
  if (session.role === "member" && userId !== session.userId) {
    return Response.json({ error: { code: "forbidden", message: "Solo puedes cargar imágenes para tu propia web." } }, { status: 403 });
  }
  try {
    await validateProjectMember(session.organizationId, userId);
  } catch {
    return Response.json({ error: { code: "invalid_member", message: "El asesor no pertenece a este negocio." } }, { status: 422 });
  }
  if (file.size > MAX_BYTES) return Response.json({ error: { message: "La imagen no puede superar 5 MB." } }, { status: 413 });
  const saved = await saveAdvisorImage(session.organizationId, userId, kind, Buffer.from(await file.arrayBuffer()));
  if (!saved) return Response.json({ error: { message: "Usa una imagen PNG o JPG; la foto también acepta WebP." } }, { status: 422 });
  return Response.json({ ok: true, ...saved });
});
