import { apiError } from "@/lib/api";
import { maxImageBytes } from "@/lib/product-images";
import { socialRoute } from "@/server/social/http";
import { socialPhotoUrl, storeSocialPhoto } from "@/server/social/media";

export const dynamic = "force-dynamic";

/** Sube una foto propia (multipart) y la deja lista para Facebook e Instagram. */
export const POST = socialRoute(async (session, req: Request) => {
  const limit = maxImageBytes();
  const tooLarge = () => apiError(413, "too_large", `La foto pesa más de ${Math.round(limit / 1024 / 1024)} MB.`);
  if (Number(req.headers.get("content-length")) > limit + 1024 * 1024) return tooLarge();
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return apiError(422, "missing_file", "No se pudo leer la foto.");
  if (file.size > limit) return tooLarge();
  const stored = await storeSocialPhoto(session.organizationId, new Uint8Array(await file.arrayBuffer()), new URL(req.url).searchParams.get("para") === "historia" ? "story" : "post");
  if (!stored) return apiError(422, "invalid_image", "Ese archivo no es una foto que podamos usar. Prueba con JPG, PNG o WEBP.");
  return Response.json({ file: stored, url: socialPhotoUrl(session.organizationId, stored) }, { status: 201 });
});
