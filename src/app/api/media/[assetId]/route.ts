import { apiError, withAuth } from "@/lib/api";
import { findReadableAsset } from "@/server/inbox/media-access";
import { assetViewHeaders, parseByteRange } from "@/server/media-path";
import { acceptsWebp, readOptimizedWebp } from "@/server/media-optimization";
import {
  ensureAssetAvailable,
  readMediaFile,
} from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ assetId: string }> };

/**
 * 008 — Sirve el binario de un adjunto desde el volumen local. Solo con
 * sesión y dentro de la organización (un asset ajeno responde 404: jamás se
 * filtra existencia entre tenants). Si el archivo aún no se descargó,
 * intenta on-demand contra Graph; si Meta ya lo expiró → 410.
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

  try {
    const optimized = asset.mimeType?.startsWith("image/") && acceptsWebp(req.headers.get("accept"))
      ? await readOptimizedWebp(session.organizationId, assetId)
      : null;
    const data = optimized ?? await readMediaFile(session.organizationId, assetId);
    const headers = {
      ...assetViewHeaders(optimized ? "image/webp" : asset.mimeType, asset.fileName),
      "accept-ranges": "bytes",
    };
    // Safari solo reproduce audio y video si el servidor entrega por partes.
    const range = parseByteRange(req.headers.get("range"), data.byteLength);
    if (range === "invalid") {
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${data.byteLength}` } });
    }
    const body = range ? data.subarray(range.start, range.end + 1) : data;
    return new Response(new Uint8Array(body), {
      status: range ? 206 : 200,
      headers: {
        ...headers,
        "content-length": String(body.byteLength),
        ...(range ? { "content-range": `bytes ${range.start}-${range.end}/${data.byteLength}` } : {}),
      },
    });
  } catch {
    return apiError(410, "gone", "El archivo del adjunto no está en el volumen");
  }
});
