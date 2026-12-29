import { apiError, withAuth } from "@/lib/api";
import { findReadableAsset } from "@/server/inbox/media-access";
import { assetViewHeaders } from "@/server/media-path";
import { pickFile, requestedView, streamFile } from "@/server/files/serve";
import { ensureAssetAvailable } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

/** WhatsApp no manda nombre en fotos y videos: al descargar lleva al menos su extensión real. */
function fallbackName(assetId: string, mime: string | null, download: boolean): string | null {
  const type = mime?.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = ({ "image/jpeg": "jpg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "video/quicktime": "mov", "video/3gpp": "3gp" } as Record<string, string>)[type] ?? /^(?:image|audio|video|application)\/(png|webp|gif|ogg|aac|amr|wav|mp4|pdf)$/.exec(type)?.[1];
  return download ? `${assetId}${extension ? `.${extension}` : ""}` : null;
}

type Params = { params: Promise<{ assetId: string }> };

/**
 * 008 — Sirve el binario de un adjunto desde el volumen local. Solo con
 * sesión y dentro de la organización (un asset ajeno responde 404: jamás se
 * filtra existencia entre tenants). Si el archivo aún no se descargó,
 * intenta on-demand contra Graph; si Meta ya lo expiró → 410.
 *
 * Al verlo sale la versión ligera (`?v=thumb|preview`); `?download=1` entrega
 * siempre los bytes originales con su nombre.
 */
export const GET = withAuth(async (session, req: Request, ctx: Params) => {
  const { assetId } = await ctx.params;
  if (!/^[\w.-]{1,64}$/.test(assetId)) {
    return apiError(422, "invalid", "assetId inválido");
  }
  let asset = await findReadableAsset(session, assetId);
  if (!asset) return apiError(404, "not_found", "Adjunto no encontrado");

  if (asset.kind === "location" || asset.kind === "contacts") {
    // Sin binario: el payload viaja en el DTO del mensaje.
    return apiError(404, "no_binary", "Este adjunto no tiene archivo");
  }

  if (asset.fetchStatus !== "available") {
    // On-demand: reintenta la descarga en el momento (pending o failed).
    asset = (await ensureAssetAvailable(session.organizationId, assetId)) ?? asset;
  }
  if (asset.fetchStatus !== "available" || !asset.storagePath) {
    return apiError(
      410,
      "gone",
      "El contenido ya no está disponible (expiró en WhatsApp antes de poder copiarse)"
    );
  }

  // Las filas de chat guardan la ruta con el negocio delante; el archivo se llama como el adjunto.
  const file = await pickFile(session.organizationId, assetId, asset.mimeType, req);
  const { download } = requestedView(req);
  const headers = assetViewHeaders(file?.mime ?? asset.mimeType, asset.fileName ?? fallbackName(assetId, asset.mimeType, download), download);
  const response = file && await streamFile(req, session.organizationId, file, headers);
  return response ?? apiError(410, "gone", "El archivo del adjunto no está en el volumen");
});
