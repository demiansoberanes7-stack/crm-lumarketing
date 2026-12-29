import { providerFetch } from "@/server/providers/fetch";
import { isTranscriptionEnabled, getEnv } from "@/lib/env";
import { detectAudioFormat } from "@/server/voice/audio-format";

export const MAX_TRANSCRIPTION_BYTES = 25 * 1024 * 1024;
const TIMEOUT_MS = 45_000;
const OGG_MIME = /^audio\/(ogg|opus)(?:;|$)/i;

/**
 * Umbrales sobre las métricas que devuelve Whisper. Son conservadores y parten
 * de los que usa el propio modelo (-1.0, 2.4 y 0.6); falta ajustarlos con
 * audios reales de clientes.
 */
const UNCERTAIN_LOGPROB = -0.8;
const REPETITION_RATIO = 2.4;
const SILENCE_PROB = 0.6;

/** Frases que Whisper inventa cuando el audio trae silencio o ruido. */
const HALLUCINATIONS =
  /^(subt[ií]tulos (realizados )?por.*|gracias por ver( el v[ií]deo)?|thanks for watching|suscr[ií]bete.*|amara\.org.*)[.!¡\s]*$/i;

export type TranscriptionInput = {
  data: Buffer | Uint8Array;
  mimeType: string | null;
  fileName?: string | null;
};

export type TranscriptionFailure =
  | "disabled"
  | "unsupported"
  | "too_large"
  | "not_configured"
  | "unauthorized"
  | "rate_limited"
  | "provider_error";

export type TranscriptionResult =
  | {
      ok: true;
      text: string;
      /** 0 a 1; null cuando el proveedor no la informa. */
      confidence: number | null;
      /** El texto puede no ser lo que se dijo: hay que confirmarlo. */
      uncertain: boolean;
      /** El audio no trae palabras reconocibles (`text` vacío). */
      noSpeech: boolean;
      language: string | null;
      durationSeconds: number | null;
    }
  | {
      ok: false;
      status: TranscriptionFailure;
      detail: string;
      retryable: boolean;
      retryAfterMs?: number;
    };

type Segment = {
  start?: unknown;
  end?: unknown;
  avg_logprob?: unknown;
  no_speech_prob?: unknown;
  compression_ratio?: unknown;
};

function failure(
  status: TranscriptionFailure,
  detail: string,
  retryable = false,
  retryAfterMs?: number
): TranscriptionResult {
  return { ok: false, status, detail, retryable, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) };
}

function retryAfter(headers: Headers): number | undefined {
  const seconds = Number(headers.get("retry-after") ?? NaN);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** Lee la respuesta sin confiar en su forma: solo `text` es obligatorio. */
export function interpretTranscription(json: unknown): TranscriptionResult {
  const body = (json && typeof json === "object" ? json : {}) as {
    text?: unknown;
    language?: unknown;
    duration?: unknown;
    segments?: unknown;
  };
  if (typeof body.text !== "string") {
    return failure("provider_error", "El proveedor no devolvió transcripción", true);
  }
  const text = body.text.trim();
  const segments = (Array.isArray(body.segments) ? body.segments : []) as Segment[];

  // Promedios ponderados por duración: un «mm» final no hunde una nota clara.
  let weight = 0;
  let logprob = 0;
  let silence = 0;
  let repetitive = false;
  for (const segment of segments) {
    const value = num(segment?.avg_logprob);
    if (value === null) continue;
    const seconds = Math.max(0.1, (num(segment.end) ?? 1) - (num(segment.start) ?? 0));
    weight += seconds;
    logprob += value * seconds;
    silence += (num(segment.no_speech_prob) ?? 0) * seconds;
    if ((num(segment.compression_ratio) ?? 0) > REPETITION_RATIO) repetitive = true;
  }
  const average = weight > 0 ? logprob / weight : null;
  const silent = weight > 0 && silence / weight > SILENCE_PROB && (average ?? 0) < UNCERTAIN_LOGPROB;
  const noSpeech = !/[\p{L}\p{N}]/u.test(text) || silent || HALLUCINATIONS.test(text);

  return {
    ok: true,
    text: noSpeech ? "" : text,
    confidence: average === null ? null : Math.min(1, Math.exp(average)),
    uncertain: !noSpeech && ((average !== null && average < UNCERTAIN_LOGPROB) || repetitive),
    noSpeech,
    language: typeof body.language === "string" ? body.language.slice(0, 40) : null,
    durationSeconds: num(body.duration),
  };
}

/**
 * B4 — frontera pública de transcripción. El resto del CRM no conoce si el
 * proveedor es cloud o self-hosted, y ningún secreto entra en el resultado o
 * en los logs.
 */
export async function transcribeAudio(input: TranscriptionInput): Promise<TranscriptionResult> {
  if (!isTranscriptionEnabled()) return failure("disabled", "Transcripción desactivada");
  if (input.data.byteLength > MAX_TRANSCRIPTION_BYTES) {
    return failure("too_large", "La transcripción acepta audios de hasta 25 MB");
  }
  const format = detectAudioFormat(input.data)
    ?? (OGG_MIME.test(input.mimeType ?? "") ? { mimeType: "audio/ogg", extension: "ogg" } : null);
  if (!format) return failure("unsupported", "El archivo no es un audio reconocido");

  const env = getEnv();
  const apiKey = env.TRANSCRIPTION_PROVIDER === "cloud" ? env.TRANSCRIPTION_API_KEY?.trim() : undefined;
  if (env.TRANSCRIPTION_PROVIDER === "cloud" && !apiKey) {
    return failure("not_configured", "Proveedor de transcripción sin credencial");
  }

  const request = (detailed: boolean) => {
    const body = new FormData();
    body.append("file", new Blob([new Uint8Array(input.data)], { type: format.mimeType }), `nota.${format.extension}`);
    body.append("model", env.TRANSCRIPTION_MODEL);
    body.append("temperature", "0");
    if (env.TRANSCRIPTION_LANGUAGE) body.append("language", env.TRANSCRIPTION_LANGUAGE);
    // `verbose_json` trae las métricas con las que se decide si se entendió.
    if (detailed) body.append("response_format", "verbose_json");
    return providerFetch("transcription", `${env.TRANSCRIPTION_BASE_URL.replace(/\/+$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  };

  try {
    let response = await request(true);
    // Hay modelos que no conocen `verbose_json`: se acepta el texto sin métricas.
    if (response.status === 400) response = await request(false);
    if (!response.ok) {
      const detail = `El proveedor respondió HTTP ${response.status}`;
      if (response.status === 401 || response.status === 403) return failure("unauthorized", detail);
      if (response.status === 429) return failure("rate_limited", detail, true, retryAfter(response.headers));
      if (response.status === 413) return failure("too_large", detail);
      if ([400, 415, 422].includes(response.status)) return failure("unsupported", detail);
      return failure("provider_error", detail, response.status >= 500 || response.status === 408);
    }
    return interpretTranscription(await response.json());
  } catch {
    return failure("provider_error", "No se pudo contactar al proveedor de transcripción", true);
  }
}
