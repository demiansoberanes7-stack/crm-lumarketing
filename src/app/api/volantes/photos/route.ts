import { apiError, withPermission } from "@/lib/api";
import { saveFreeFlyerPhoto } from "@/server/flyers/free";

export const dynamic = "force-dynamic";

const MAX_MB = 15;

export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const tooLarge = () => apiError(413, "too_large", `La foto pesa más de ${MAX_MB} MB.`);
  if (Number(req.headers.get("content-length")) > (MAX_MB + 1) * 1024 * 1024) return tooLarge();
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return apiError(422, "missing_file", "Falta la foto.");
  if (file.size > MAX_MB * 1024 * 1024) return tooLarge();
  const photo = await saveFreeFlyerPhoto(session.organizationId, new Uint8Array(await file.arrayBuffer()));
  return photo ? Response.json(photo, { status: 201 }) : apiError(422, "invalid_image", "No se pudo leer la foto. Usa JPG, PNG o WebP.");
});
