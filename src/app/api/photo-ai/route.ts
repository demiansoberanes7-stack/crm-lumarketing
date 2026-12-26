import { apiError, withAuth } from "@/lib/api";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { MAX_PHOTO_BYTES, PHOTO_TYPES, photoFixesSchema } from "@/lib/photo-ai";
import { featureOn } from "@/server/features";
import { editPhoto } from "@/server/photo-ai";

export const dynamic = "force-dynamic";
const HEARTBEAT_MS = 8_000;

/** Una foto entra y sale editada en la misma respuesta. No se guarda en ningún lado. */
export const POST = withAuth(async (session, req: Request) => {
  if (!featureOn("fotos")) return new Response(null, { status: 404 });
  if (!PHOTO_TYPES.includes(req.headers.get("content-type") ?? "")) return apiError(415, "type", "Usa fotos JPG, PNG o WebP.");
  const fixes = photoFixesSchema.safeParse((new URL(req.url).searchParams.get("arreglos") ?? "").split(","));
  if (!fixes.success) return apiError(422, "fixes", "Elige al menos un arreglo.");
  if (Number(req.headers.get("content-length")) > MAX_PHOTO_BYTES) return apiError(413, "size", "La foto pasa de 15 MB.");
  // Cada foto cuesta: un tope por persona evita una cuenta sorpresa.
  const limit = await checkDistributedRateLimit(`photo-ai:${session.userId}`, { max: 80, windowMs: 60 * 60_000 });
  if (!limit.allowed) return apiError(429, "rate_limited", "Llegaste a 80 fotos en una hora. Espera un poco.");
  const photo = await readPhoto(req);
  if (!photo) return apiError(413, "size", "La foto está vacía o pasa de 15 MB.");

  const stop = new AbortController();
  req.signal.addEventListener("abort", () => stop.abort());
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const beat = setInterval(() => { try { controller.enqueue(encoder.encode("\n")); } catch { stop.abort(); } }, HEARTBEAT_MS);
      try {
        controller.enqueue(encoder.encode("\n"));
        const answer = await editPhoto(session.organizationId, photo, fixes.data, stop.signal);
        controller.enqueue(encoder.encode(JSON.stringify(answer)));
        controller.close();
      } catch { /* la persona cerró la pantalla */ } finally { clearInterval(beat); }
    },
    cancel: () => stop.abort(),
  });
  return new Response(body, { headers: { "content-type": "application/json", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
});

async function readPhoto(req: Request): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > MAX_PHOTO_BYTES) return null;
    chunks.push(chunk);
  }
  return total ? Buffer.concat(chunks) : null;
}
