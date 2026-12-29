import { apiError, withAuth } from "@/lib/api";
import { ADVISOR_IMAGE_MAX_BYTES, saveAdvisorImage } from "@/server/advisor-portal/photo";
import { saveProfilePhoto } from "@/server/advisor-portal/profile";
import { listProjectMembers } from "@/server/projects/members";

export const dynamic = "force-dynamic";
const TOO_BIG = "La foto no puede superar 5 MB.";

/** Cambia la foto de quien abrió la sesión; la usan su perfil, sus volantes y su web. */
export const POST = withAuth(async (session, req: Request) => {
  if (session.visiting) return apiError(403, "visiting", "Estás de visita en este negocio.");
  const declared = Number(req.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0 || declared > ADVISOR_IMAGE_MAX_BYTES + 512 * 1024) return apiError(413, "too_large", TOO_BIG);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return apiError(422, "missing", "Elige una foto.");
  if (file.size > ADVISOR_IMAGE_MAX_BYTES) return apiError(413, "too_large", TOO_BIG);
  const member = (await listProjectMembers(session.organizationId)).find((item) => item.userId === session.userId);
  if (!member) return apiError(403, "forbidden", "No perteneces a este equipo.");
  const saved = await saveAdvisorImage(session.organizationId, session.userId, "photo", Buffer.from(await file.arrayBuffer()));
  if (!saved) return apiError(422, "invalid_image", "Usa una foto JPG, PNG o WebP.");
  await saveProfilePhoto(session.organizationId, { id: member.userId, name: member.name }, saved.path);
  return Response.json({ photoUrl: saved.url });
});
