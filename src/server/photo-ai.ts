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
/** Se eligió porque edita y su proveedor no conserva las fotos. */
const DEFAULT_MODEL = "krea/k3-edit";
const OPENROUTER = "https://openrouter.ai/api";
const photoModel = () => process.env.PHOTO_AI_MODEL?.trim() || DEFAULT_MODEL;

/**
 * De qué cuenta sale. La clave propia de fotos va siempre a OpenRouter; sin
 * ella sirve la del agente, salvo que la IA del CRM sea Groq, que no edita fotos.
 */
async function photoAccount(organizationId: string): Promise<{ token: string; url: string } | null> {
  const own = process.env.PHOTO_AI_API_KEY?.trim();
  if (own) return { token: own, url: `${(process.env.PHOTO_AI_BASE_URL?.trim() || OPENROUTER).replace(/\/+$/, "")}/v1/images` };
  const base = getEnv().OPENROUTER_BASE_URL.replace(/\/+$/, "");
  if (/(^|\.)groq\.com$/.test(new URL(base).hostname)) return null;
  const { token } = await resolveAiConfig(organizationId);
  return token ? { token, url: `${base}/v1/images` } : null;
}
export const photosReady = async (organizationId: string) => (await photoAccount(organizationId)) !== null;
/** Krea conserva la forma de la foto sola; los demás necesitan que se les pida. */
const shape = (model: string, width: number, height: number) => model.startsWith("krea/") ? { resolution: "2K" } : { aspect_ratio: nearestRatio(width, height) };

const failed = (error: string, retry = false): PhotoAnswer => ({ error, retry });

function explain(status: number, detail: string): PhotoAnswer {
  if (status === 401 || status === 403) return failed("La clave de la IA no fue aceptada. Revísala en Hostinger: PHOTO_AI_API_KEY.");
  if (status === 402) return failed("La cuenta de la IA no tiene saldo.");
  if (/zdr|zero data|data policy|no endpoints/i.test(detail)) return failed("El modelo elegido no ofrece edición sin conservar las fotos, así que no se envió. Elige otro en PHOTO_AI_MODEL.");
  if (status === 404) return failed("La cuenta de IA conectada no edita fotos. Hace falta una clave de OpenRouter en PHOTO_AI_API_KEY.");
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
    const account = await photoAccount(organizationId);
    if (!account) return failed("Falta la clave de OpenRouter para las fotos.");
    let width: number; let height: number; let send: Buffer;
    try {
      // `rotate` endereza según la cámara; al volver a guardar se van la ubicación y los datos del teléfono.
      const upright = await sharp(original, { limitInputPixels: 60_000_000 }).rotate().toBuffer({ resolveWithObject: true });
      ({ width, height } = upright.info);
      send = await sharp(upright.data).resize({ width: SEND_SIDE, height: SEND_SIDE, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
    } catch { return failed("No se pudo leer esta foto. Usa JPG, PNG o WebP."); }

    used = true;
    const response = await fetch(account.url, {
      method: "POST",
      headers: { authorization: `Bearer ${account.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        model, prompt: photoPrompt(fixes), ...shape(model, width, height),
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
