import { apiError } from "@/lib/api";
import { SOCIAL_VIDEO } from "@/lib/social-posts";
import { socialRoute } from "@/server/social/http";
import { socialPhotoUrl, storeSocialVideo } from "@/server/social/media";

export const dynamic = "force-dynamic";

/** Sube el video de un reel o de una historia. El cuerpo es el archivo tal cual, para no cargarlo en memoria. */
export const POST = socialRoute(async (session, req: Request) => {
  const tooLarge = () => apiError(413, "too_large", `El video pesa más de ${SOCIAL_VIDEO.maxBytes / 1024 / 1024} MB.`);
  if (Number(req.headers.get("content-length")) > SOCIAL_VIDEO.maxBytes) return tooLarge();
  if (!req.body) return apiError(422, "missing_file", "No se pudo leer el video.");
  const stored = await storeSocialVideo(session.organizationId, req.body);
  if ("problem" in stored) return stored.problem === "size" ? tooLarge() : apiError(422, "invalid_video", "Ese archivo no es un video MP4 o MOV.");
  return Response.json({ file: stored.file, url: socialPhotoUrl(session.organizationId, stored.file) }, { status: 201 });
});
