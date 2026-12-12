import { isTranscriptionEnabled, getEnv } from "@/lib/env";

export const MAX_TRANSCRIPTION_BYTES = 16 * 1024 * 1024;
const AUDIO_MIME = /^audio\/(ogg|opus)(?:;|$)/i;

export type TranscriptionInput = {
  data: Buffer | Uint8Array;
  mimeType: string | null;
  fileName?: string | null;
};

export type TranscriptionResult =
  | { ok: true; text: string }
  | { ok: false; status: "disabled" | "unsupported" | "too_large" | "not_configured" | "provider_error"; detail: string };

/**
 * B4 — frontera pública de transcripción. El resto del CRM no conoce si el
 * proveedor es cloud o self-hosted, y ningún secreto entra en el resultado o
 * en los logs.
 */
export async function transcribeAudio(input: TranscriptionInput): Promise<TranscriptionResult> {
  if (!isTranscriptionEnabled()) {
    return { ok: false, status: "disabled", detail: "Transcripción desactivada" };
  }
  if (!AUDIO_MIME.test(input.mimeType ?? "") || input.data.byteLength > MAX_TRANSCRIPTION_BYTES) {
    return {
      ok: false,
      status: input.data.byteLength > MAX_TRANSCRIPTION_BYTES ? "too_large" : "unsupported",
      detail: "La transcripción solo acepta audio/ogg u audio/opus de hasta 16 MB",
    };
  }

  const env = getEnv();
  const apiKey = env.TRANSCRIPTION_PROVIDER === "cloud" ? env.TRANSCRIPTION_API_KEY?.trim() : undefined;
  if (env.TRANSCRIPTION_PROVIDER === "cloud" && !apiKey) {
    return { ok: false, status: "not_configured", detail: "Proveedor de transcripción sin credencial" };
  }

  const body = new FormData();
  body.append("file", new Blob([new Uint8Array(input.data)], { type: input.mimeType ?? "audio/ogg" }), input.fileName ?? "voice.ogg");
  body.append("model", env.TRANSCRIPTION_MODEL);
  try {
    const response = await fetch(`${env.TRANSCRIPTION_BASE_URL.replace(/\/+$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      body,
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      return { ok: false, status: "provider_error", detail: `El proveedor respondió HTTP ${response.status}` };
    }
    const json = (await response.json()) as { text?: unknown };
    const text = typeof json.text === "string" ? json.text.trim() : "";
    return text ? { ok: true, text } : { ok: false, status: "provider_error", detail: "El proveedor no devolvió transcripción" };
  } catch {
    return { ok: false, status: "provider_error", detail: "No se pudo contactar al proveedor de transcripción" };
  }
}
