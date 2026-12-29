import { apiError, withPermission } from "@/lib/api";
import { saveFlyerLogo } from "@/server/flyers/logo";

export const dynamic = "force-dynamic";

const MAX_MB = 10;

/** Sube un logo solo para volantes; el de la empresa no cambia. */
export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const tooLarge = () => apiError(413, "too_large", `El logo pesa más de ${MAX_MB} MB.`);
  if (Number(req.headers.get("content-length")) > (MAX_MB + 1) * 1024 * 1024) return tooLarge();
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return apiError(422, "missing_file", "Falta el logo.");
  if (file.size > MAX_MB * 1024 * 1024) return tooLarge();
  const logo = await saveFlyerLogo(session.organizationId, new Uint8Array(await file.arrayBuffer()));
  return logo ? Response.json({ logo }, { status: 201 }) : apiError(422, "invalid_image", "No se pudo leer el logo. Usa PNG, JPG o WebP.");
});
