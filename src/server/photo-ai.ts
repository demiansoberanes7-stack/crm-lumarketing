import sharp from "sharp";
import { getEnv } from "@/lib/env";
import { resolveAiConfig } from "@/lib/ai";
import { nearestRatio, photoPrompt, type PhotoAnswer, type PhotoFix } from "@/lib/photo-ai";
import { recordAiUsage } from "@/server/ai/usage";

/**
 * Edición de fotos sin guardar nada: la foto entra, sale editada en la misma
 * respuesta y solo existe en memoria mientras tanto. Ni disco, ni base, ni
 * registros. Por eso no hay limpieza que pueda fallar.
 */
const SEND_SIDE = 2048;
const OUTPUT_SIDE = 4096;
const MAX_ANSWER_BYTES = 60 * 1024 * 1024;
const TIMEOUT_MS = 180_000;
/** Cada foto ocupa memoria mientras se edita. */
const MAX_AT_ONCE = 3;
let working = 0;

export const photoRetentionMinutes = () => {
  const value = Number(process.env.PHOTO_AI_RETENTION_MINUTES);
  return Number.isFinite(value) && value >= 1 && value <= 120 ? value : 15;
};
const photoModel = () => process.env.PHOTO_AI_MODEL?.trim() || "black-forest-labs/flux.2-pro";

const failed = (error: string, retry = false): PhotoAnswer => ({ error, retry });

function explain(status: number, detail: string): PhotoAnswer {
  if (status === 401 || status === 403) return failed("La clave de la IA no fue aceptada. Revísala en Ajustes → Agente IA.");
  if (status === 402) return failed("La cuenta de la IA no tiene saldo.");
  if (status === 404 || /zdr|data policy|no endpoints/i.test(detail)) return failed("El modelo elegido no ofrece edición sin conservar las fotos, así que no se envió. Elige otro en PHOTO_AI_MODEL.");
  if (status === 429 || status >= 500) return failed("La IA está ocupada. Intenta otra vez en un momento.", true);
  return failed("La IA no pudo editar esta foto.");
}

export async function editPhoto(organizationId: string, original: Uint8Array, fixes: PhotoFix[], signal: AbortSignal): Promise<PhotoAnswer> {
  if (working >= MAX_AT_ONCE) return failed("Hay otras fotos en proceso. Espera un momento.", true);
  working++;
  const started = Date.now();
  const model = photoModel();
  let used = false;
  let ok = false;
  try {
    const { token } = await resolveAiConfig(organizationId);
    if (!token) return failed("Falta la clave de la IA en Ajustes → Agente IA.");
    let width: number; let height: number; let send: Buffer;
    try {
      // `rotate` endereza según la cámara; al volver a guardar se van la ubicación y los datos del teléfono.
      const upright = await sharp(original, { limitInputPixels: 60_000_000 }).rotate().toBuffer({ resolveWithObject: true });
      ({ width, height } = upright.info);
      send = await sharp(upright.data).resize({ width: SEND_SIDE, height: SEND_SIDE, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
    } catch { return failed("No se pudo leer esta foto. Usa JPG, PNG o WebP."); }

    used = true;
    const response = await fetch(`${getEnv().OPENROUTER_BASE_URL.replace(/\/+$/, "")}/v1/images`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        model, prompt: photoPrompt(fixes), aspect_ratio: nearestRatio(width, height),
        input_references: [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${send.toString("base64")}` } }],
        // Solo proveedores que no guardan la foto ni entrenan con ella.
        provider: { zdr: true, data_collection: "deny" },
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    if (!response.ok) return explain(response.status, (await response.text()).slice(0, 1000));
    if (Number(response.headers.get("content-length")) > MAX_ANSWER_BYTES) return failed("La IA devolvió una imagen demasiado grande.");
    const data = (await response.json()) as { data?: { b64_json?: string }[] };
    const encoded = data.data?.[0]?.b64_json;
    if (!encoded) return failed("La IA no devolvió una foto. Intenta otra vez.", true);
    const scale = Math.min(1, OUTPUT_SIDE / Math.max(width, height));
    const result = await sharp(Buffer.from(encoded, "base64"), { limitInputPixels: 60_000_000 })
      .resize({ width: Math.round(width * scale), height: Math.round(height * scale), fit: "cover" }).flatten({ background: "#ffffff" }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    ok = true;
    return { image: result.toString("base64") };
  } catch {
    // Sin el detalle a propósito: podría traer parte de la imagen.
    return signal.aborted ? failed("Cancelado.") : failed("La IA tardó demasiado o no respondió.", true);
  } finally {
    working--;
    if (used) void recordAiUsage({ organizationId, source: "fotos", model, ok, ms: Date.now() - started });
  }
}
