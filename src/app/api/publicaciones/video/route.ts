import { apiError } from "@/lib/api";
import { SOCIAL_LIMITS } from "@/lib/social-posts";
import { socialRoute } from "@/server/social/http";
import { socialPhotoUrl } from "@/server/social/media";
import { storeSocialVideo } from "@/server/social/video";

export const dynamic = "force-dynamic";

const PROBLEMS = {
  too_large: [413, `El video pesa más de ${SOCIAL_LIMITS.videoBytes / 1024 / 1024} MB. Recórtalo o bájale la calidad.`],
  invalid: [422, "Ese archivo no es un video MP4 o MOV que podamos usar."],
  duration: [422, "El video debe durar entre 3 segundos y 15 minutos."],
} as const;

/** Recibe el archivo tal cual en el cuerpo, para guardarlo por partes sin ocupar memoria. */
export const POST = socialRoute(async (session, req: Request) => {
  const fail = (problem: keyof typeof PROBLEMS) => apiError(PROBLEMS[problem][0], problem, PROBLEMS[problem][1]);
  if (Number(req.headers.get("content-length")) > SOCIAL_LIMITS.videoBytes) return fail("too_large");
  if (!req.body) return fail("invalid");
  const stored = await storeSocialVideo(session.organizationId, req.body);
  if ("problem" in stored) return fail(stored.problem);
  return Response.json({ file: stored.file, url: socialPhotoUrl(session.organizationId, stored.file) }, { status: 201 });
});
