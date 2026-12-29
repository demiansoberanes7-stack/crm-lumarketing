import type { z } from "zod";
import { getEnv, isAiConfigured, resolveAiToken } from "@/lib/env";
import { recordAiUsage, type AiSource } from "@/server/ai/usage";
import { getAiDbToken } from "@/server/ai/credentials";
import { activeBackup, type AiTarget } from "@/server/ai/backup";
import { providerFetch } from "@/server/providers/fetch";
import { amendOutcome, isDown } from "@/server/providers/health";

/**
 * Adaptador LLM OpenRouter-compatible — ÚNICA frontera con el proveedor de IA
 * (Constitución II). Regla operativa: la salida del modelo es impredecible;
 * todo consumo pasa por extracción robusta + Zod + reintentos, y un hipo del
 * proveedor jamás propaga excepción (resultado `error` tipado).
 */

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ChatJsonResult<T> =
  | { ok: true; data: T; raw: string }
  | { ok: false; error: "not_configured" | "provider_error" | "invalid_output"; detail: string };

export type ChatTextStream = {
  deltas: AsyncGenerator<string, void, unknown>;
  finished: Promise<string>;
};

const MAX_ATTEMPTS = 3;
/**
 * Los límites de los tiers gratuitos (p. ej. Groq: 8000 tokens/min) llegan como
 * HTTP 429 y NO se disuelven en 500 ms: la ventana se vacía poco a poco. Por
 * eso el rate limit tiene su propia bolsa de intentos y esperas largas — un
 * turno que no espera es un turno que escala a mano humana.
 */
const MAX_RATE_LIMIT_ATTEMPTS = 5;
const RATE_LIMIT_BACKOFF_MS = [5_000, 10_000, 20_000, 30_000];
const RETRY_DELAY_MS = 500;

/** Error HTTP del proveedor que conserva status y la espera que pidió. */
class ProviderHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;
  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "ProviderHttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function isRateLimit(err: unknown): boolean {
  return err instanceof ProviderHttpError && err.status === 429;
}

function retryDelayMs(failureIndex: number, err: unknown, rateLimited: boolean): number {
  if (!rateLimited) return RETRY_DELAY_MS * failureIndex;
  const base =
    RATE_LIMIT_BACKOFF_MS[
      Math.min(Math.max(failureIndex - 1, 0), RATE_LIMIT_BACKOFF_MS.length - 1)
    ] ?? RATE_LIMIT_BACKOFF_MS[RATE_LIMIT_BACKOFF_MS.length - 1]!;
  const hinted = err instanceof ProviderHttpError ? err.retryAfterMs : undefined;
  // El hint del proveedor subestima a veces la ventana; se respeta pero con
  // piso (el backoff base) y techo para no colgar un turno más de 45 s.
  return Math.min(Math.max(base, (hinted ?? 0) + 1_000), 45_000);
}

/** `Retry-After` (segundos) o el "try again in Xs" que devuelve Groq. */
function parseRetryAfterMs(res: Response, body: string): number | undefined {
  const header = res.headers.get("retry-after");
  const seconds = header ? Number(header) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const match = body.match(/try again in (\d+(?:\.\d+)?)s/i);
  if (match) return Math.ceil(Number(match[1]) * 1000);
  return undefined;
}

/**
 * Resuelve token+model para una organización. La clave guardada desde
 * Configuración (BD, cifrada; agente y copiloto comparten una sola) tiene
 * PRIORIDAD sobre la variable de entorno `OPENROUTER_API_TOKEN`, que queda
 * como respaldo de despliegue. El modelo sigue definiéndose en el entorno.
 */
export async function resolveAiConfig(organizationId: string) {
  let dbToken: string | null = null;
  if (organizationId) {
    try {
      dbToken = await getAiDbToken(organizationId);
    } catch {
      dbToken = null; // degradación: si la BD falla, se usa el respaldo del entorno
    }
  }
  return {
    token: dbToken || resolveAiToken(),
    model: process.env.OPENROUTER_MODEL?.trim() || undefined,
  };
}

export async function chatJson<T>(
  schema: z.ZodType<T>,
  messages: ChatMessage[],
  opts?: {
    model?: string;
    judge?: boolean;
    timeoutMs?: number;
    organizationId?: string;
    apiKey?: string;
    baseUrl?: string;
    /** Quién la pidió, para la cuenta de consumo. */
    source?: AiSource;
    /** Un solo intento y sin respaldo: la respuesta puede seguir sin este paso. */
    quick?: boolean;
  }
): Promise<ChatJsonResult<T>> {
  // Resolve env-var config
  let dbToken: string | undefined;
  if (opts?.organizationId && !opts?.apiKey) {
    const cfg = await resolveAiConfig(opts.organizationId);
    dbToken = cfg.token;
  }

  const token = opts?.apiKey || undefined;
  if (!isAiConfigured(token ?? dbToken)) {
    return {
      ok: false,
      error: "not_configured",
      detail: "Sin clave de IA configurada (Configuración → Agente)",
    };
  }
  const env = getEnv();
  const model =
    opts?.model ??
    (opts?.judge
      ? (env.OPENROUTER_JUDGE_MODEL ?? env.OPENROUTER_MODEL)
      : env.OPENROUTER_MODEL);
  if (!model?.trim()) {
    return {
      ok: false,
      error: "not_configured",
      detail: "Sin OPENROUTER_MODEL configurado",
    };
  }

  // Con clave, dirección o modelo explícitos (pruebas, juez del Laboratorio) se
  // pidió ESE proveedor. Repetir aquí es seguro: una respuesta de IA no escribe nada.
  const backup = opts?.apiKey || opts?.baseUrl || opts?.model || opts?.judge || opts?.quick
    ? null
    : await activeBackup(opts?.organizationId);
  const tryBackup = async (attempts: number): Promise<ChatJsonResult<T> | null> => {
    for (let tries = 0; backup && tries < attempts; tries++) {
      const raw = await callProvider(backup.model, messages, opts?.timeoutMs, undefined, undefined, opts, backup).catch(() => null);
      const parsed = raw === null ? null : schema.safeParse(extractJson(raw));
      if (raw !== null && parsed?.success) return { ok: true, data: parsed.data, raw };
    }
    return null;
  };
  const backupFirst = Boolean(backup && (backup.primary || isDown("ai")));
  if (backupFirst) {
    const answer = await tryBackup(2);
    if (answer) return answer;
  }

  let lastDetail = "";
  let rateLimited = false;
  let attempt = 1;
  while (attempt <= MAX_RATE_LIMIT_ATTEMPTS) {
    const limit = opts?.quick ? 1 : rateLimited ? MAX_RATE_LIMIT_ATTEMPTS : MAX_ATTEMPTS;
    if (attempt > limit) break;

    const attemptMessages: ChatMessage[] =
      attempt === 1
        ? messages
        : [
            ...messages,
            {
              role: "system",
              content:
                "STRICT: tu respuesta anterior no fue JSON válido según el esquema. Responde ÚNICAMENTE el objeto JSON, sin explicaciones ni markdown.",
            },
          ];
    attempt += 1;
    try {
      const raw = await callProvider(model, attemptMessages, opts?.timeoutMs, token ?? dbToken, opts?.baseUrl, opts);
      const extracted = extractJson(raw);
      if (extracted === null) {
        lastDetail = `sin JSON extraíble (raw=${truncate(raw)})`;
        continue;
      }
      const parsed = schema.safeParse(extracted);
      if (!parsed.success) {
        lastDetail = `no cumple el esquema: ${parsed.error.issues
          .map((i) => i.path.join(".") + " " + i.message)
          .join("; ")} (raw=${truncate(raw)})`;
        continue;
      }
      return { ok: true, data: parsed.data, raw };
    } catch (err) {
      lastDetail = err instanceof Error ? err.message : String(err);
      rateLimited = isRateLimit(err);
      const failures = attempt - 1;
      // Con respaldo no tiene caso esperar la ventana del límite ni repetir una clave rechazada.
      if (backup && !backupFirst && err instanceof ProviderHttpError && [401, 402, 403, 429].includes(err.status)) break;
      const nextLimit = opts?.quick ? 1 : rateLimited ? MAX_RATE_LIMIT_ATTEMPTS : MAX_ATTEMPTS;
      if (failures < nextLimit) {
        await sleep(retryDelayMs(failures, err, rateLimited));
      }
    }
  }

  if (!backupFirst) {
    const answer = await tryBackup(2);
    if (answer) return answer;
  }

  const fallback = env.OPENROUTER_FALLBACK_MODEL?.trim();
  if (fallback && fallback !== model && !opts?.model && !opts?.judge && !opts?.quick) {
    const parsed = await callProvider(fallback, messages, opts?.timeoutMs, token ?? dbToken, opts?.baseUrl, opts)
      .then((raw) => ({ raw, result: schema.safeParse(extractJson(raw)) }), () => null);
    if (parsed?.result.success) return { ok: true, data: parsed.result.data, raw: parsed.raw };
  }

  return {
    ok: false,
    error: lastDetail.includes("esquema") || lastDetail.includes("JSON")
      ? "invalid_output"
      : "provider_error",
    detail: lastDetail,
  };
}

/**
 * Streaming token a token para respuestas de texto plano.
 *
 * El proveedor estilo OpenAI devuelve SSE con `choices[0].delta.content`. La
 * respuesta final se acumula para persistirla una sola vez; el consumidor debe
 * esperar `finished` antes de guardar. No se reintenta automáticamente: un
 * reintento después de emitir tokens duplicaría texto en la interfaz.
 */
export async function chatTextStream(
  messages: ChatMessage[],
  opts?: {
    model?: string;
    timeoutMs?: number;
    organizationId?: string;
  }
): Promise<ChatTextStream> {
  let dbToken: string | undefined;
  if (opts?.organizationId) {
    const cfg = await resolveAiConfig(opts.organizationId);
    dbToken = cfg.token;
  }
  if (!isAiConfigured(dbToken)) {
    throw new Error("not_configured");
  }
  const env = getEnv();
  const model = opts?.model ?? env.OPENROUTER_MODEL;
  if (!model?.trim()) throw new Error("Sin OPENROUTER_MODEL configurado");

  // Solo se cambia de proveedor antes de la primera letra: después duplicaría texto.
  const backup = opts?.model ? null : await activeBackup(opts?.organizationId);
  const main = { id: "ai" as const, baseUrl: env.OPENROUTER_BASE_URL.replace(/\/+$/, ""), token: dbToken, model };
  const spare = backup ? [{ ...backup, id: "ai_backup" as const }] : [];
  const targets = backup && (backup.primary || isDown("ai")) ? [...spare, main] : [main, ...spare];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 60_000);
  let opened: Response | null = null;
  let failure: unknown;
  for (const target of targets) {
    try {
      const res = await providerFetch(target.id, `${target.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${target.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: target.model, messages, stream: true }),
        signal: controller.signal,
      });
      if (res.ok && res.body) {
        opened = res;
        break;
      }
      const detail = (await res.text().catch(() => "")).slice(0, 500);
      failure = new ProviderHttpError(res.status, detail || res.statusText);
    } catch (error) {
      failure = error;
    }
  }
  if (!opened?.body) {
    clearTimeout(timeout);
    throw failure;
  }

  let resolveFinished: (text: string) => void;
  let rejectFinished: (error: unknown) => void;
  const finished = new Promise<string>((resolve, reject) => {
    resolveFinished = resolve;
    rejectFinished = reject;
  });
  const reader = opened.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";

  const deltas = (async function* () {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const event of events) {
          for (const line of event.split("\n")) {
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: { delta?: { content?: string } }[];
              };
              const token = parsed.choices?.[0]?.delta?.content;
              if (typeof token === "string" && token.length > 0) {
                full += token;
                yield token;
              }
            } catch {
              // Ignorar eventos de control que no sean JSON de delta.
            }
          }
        }
      }
      resolveFinished!(full);
    } catch (error) {
      rejectFinished!(error);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  })();

  return { deltas, finished };
}

async function callProvider(
  model: string,
  messages: ChatMessage[],
  timeoutMs = 60_000,
  explicitToken?: string,
  customBaseUrl?: string,
  usage?: { organizationId?: string; source?: AiSource },
  backup?: AiTarget
): Promise<string> {
  const startedAt = Date.now();
  let tokens: { prompt_tokens?: number; completion_tokens?: number } | undefined;
  let ok = false;
  const env = getEnv();
  // Explicit per-call token takes priority; env var is fallback only
  const token = backup?.token ?? (explicitToken?.trim() || resolveAiToken());
  const baseUrl = backup?.baseUrl ?? (customBaseUrl?.replace(/\/+$/, "") || env.OPENROUTER_BASE_URL);
  const provider = backup ? "ai_backup" as const : "ai" as const;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await providerFetch(provider, `${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        // El token jamás se loguea; solo viaja en este header.
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model, messages }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const providerMessage = text || res.statusText || "sin detalle";
      console.error("[LLM] HTTP error", { status: res.status, body: providerMessage });
      throw new ProviderHttpError(
        res.status,
        `El proveedor de IA respondió HTTP ${res.status}: ${truncate(providerMessage, 1000)}`,
        parseRetryAfterMs(res, providerMessage)
      );
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    tokens = json.usage;
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.length === 0) {
      amendOutcome(provider, "incompatible");
      throw new Error("respuesta del proveedor sin contenido");
    }
    ok = true;
    return content;
  } finally {
    clearTimeout(timer);
    void recordAiUsage({ organizationId: usage?.organizationId, source: usage?.source, model, ok, input: tokens?.prompt_tokens, output: tokens?.completion_tokens, ms: Date.now() - startedAt });
  }
}

/**
 * Extracción robusta de JSON de una respuesta de modelo:
 * 1) bloque ```json ... ``` (o ``` ... ```), 2) el texto completo,
 * 3) del primer `{` al último `}`.
 */
export function extractJson(raw: string): unknown | null {
  const candidates: string[] = [];
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.push(fence[1].trim());
  candidates.push(raw.trim());
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first !== -1 && last > first) {
    candidates.push(raw.slice(first, last + 1));
  }
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      // siguiente candidato
    }
  }
  return null;
}

function truncate(s: string, n = 300): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
