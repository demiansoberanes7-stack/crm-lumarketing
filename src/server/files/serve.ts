import { open } from "node:fs/promises";
import { isPublicMediaPath, mediaHeaders, parseByteRange, PUBLIC_MIME, resolveMediaFile } from "@/server/media-path";
import { countTransfer, type TransferKind } from "@/server/files/transfers";
import { ensureVariant, isVariant, type Variant } from "@/server/files/variants";
import { acceptsWebp, optimizedWebpStoragePath } from "@/server/media-optimization";

/** Lo que pide la dirección: `?download=1` siempre es el original; `?v=thumb|preview`, una versión ligera. */
export function requestedView(req: Request): { download: boolean; variant: Variant | null } {
  const params = new URL(req.url).searchParams;
  const variant = params.get("v");
  const download = params.get("download") === "1";
  return { download, variant: !download && isVariant(variant) ? variant : null };
}

type Served = { path: string; mime: string | null; kind: TransferKind };

/**
 * Qué archivo corresponde a la petición. El original solo se cambia por una
 * versión ligera al MOSTRAR una imagen y si el navegador lee WebP.
 */
export async function pickFile(organizationId: string, storagePath: string, mime: string | null | undefined, req: Request): Promise<Served | null> {
  const original = resolveMediaFile(organizationId, ...storagePath.split("/"));
  if (!original) return null;
  const { download, variant } = requestedView(req);
  const image = mime?.startsWith("image/") && mime !== "image/svg+xml";
  // La copia para envíos es JPEG a propósito: quien la pide (Meta, WhatsApp) no siempre lee WebP.
  if (!download && image && variant === "doc") {
    const path = await ensureVariant(organizationId, storagePath, variant);
    if (path) return { path, mime: "image/jpeg", kind: "vista" };
  }
  if (!download && image && acceptsWebp(req.headers.get("accept"))) {
    if (variant && variant !== "doc") {
      const path = await ensureVariant(organizationId, storagePath, variant);
      if (path) return { path, mime: "image/webp", kind: variant === "thumb" ? "miniatura" : "vista" };
    }
    const optimized = resolveMediaFile(organizationId, ...optimizedWebpStoragePath(storagePath).split("/"));
    if (optimized && await exists(optimized)) return { path: optimized, mime: "image/webp", kind: "vista" };
  }
  return { path: original, mime: null, kind: "original" };
}

async function exists(path: string): Promise<boolean> {
  const handle = await open(path, "r").catch(() => null);
  await handle?.close();
  return handle !== null;
}

const CHUNK = 256 * 1024;

/**
 * Entrega un archivo por partes. Antes se leía completo a memoria: diez
 * descargas de 100 MB eran 1 GB de RAM. `null` si el archivo no está.
 */
export async function streamFile(req: Request, organizationId: string, file: Served, headers: Record<string, string>): Promise<Response | null> {
  const handle = await open(file.path, "r").catch(() => null);
  if (!handle) {
    countTransfer(organizationId, "error", 0);
    return null;
  }
  const info = await handle.stat();
  if (!info.isFile()) { await handle.close(); return null; }
  const size = info.size;
  // La versión y el original comparten dirección: la etiqueta los distingue.
  const etag = `"${file.kind[0]}${size.toString(36)}-${Math.trunc(info.mtimeMs).toString(36)}"`;
  const common = { ...headers, etag, "accept-ranges": "bytes" };
  if (req.headers.get("if-none-match")?.split(",").some((value) => value.trim().replace(/^W\//, "") === etag)) {
    await handle.close();
    return new Response(null, { status: 304, headers: common });
  }
  const ifRange = req.headers.get("if-range");
  const part = !ifRange || ifRange === etag ? parseByteRange(req.headers.get("range"), size) : null;
  if (part === "invalid") {
    await handle.close();
    return new Response(null, { status: 416, headers: { ...common, "content-range": `bytes */${size}` } });
  }
  const start = part?.start ?? 0;
  const end = part?.end ?? size - 1;
  let position = start;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    countTransfer(organizationId, file.kind, position - start);
    await handle.close();
  };
  const body = new ReadableStream<Uint8Array>({
    // Solo se lee cuando el cliente ya recibió lo anterior.
    async pull(controller) {
      const length = Math.min(CHUNK, end - position + 1);
      if (length <= 0) { await close(); controller.close(); return; }
      try {
        const { bytesRead, buffer } = await handle.read(new Uint8Array(length), 0, length, position);
        if (bytesRead === 0) throw new Error("El archivo cambió durante la descarga");
        position += bytesRead;
        controller.enqueue(buffer.subarray(0, bytesRead));
        if (position > end) { await close(); controller.close(); }
      } catch (error) {
        await close();
        controller.error(error);
      }
    },
    cancel: close,
  }, { highWaterMark: 1 });
  return new Response(body, {
    status: part ? 206 : 200,
    headers: { ...common, "content-length": String(Math.max(0, end - start + 1)), ...(part ? { "content-range": `bytes ${start}-${end}/${size}` } : {}) },
  });
}

/**
 * Archivo público del negocio (logo, fotos del catálogo, foto del asesor, lo que
 * Meta descarga para publicar).
 *
 * Lo que no está en la lista pública sale como **404, no 403**: esta ruta no
 * tiene sesión, y un 403 sería la confirmación gratis de que el archivo del
 * cliente existe. Lo mismo para la ruta inválida que para el archivo perdido.
 */
export async function servePublicFile(req: Request, organizationId: string, segments: string[]): Promise<Response> {
  const missing = () => Response.json({ error: "not found" }, { status: 404 });
  if (!isPublicMediaPath(segments)) return missing();
  const mime = PUBLIC_MIME[segments.at(-1)!.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";
  const file = await pickFile(organizationId, segments.join("/"), mime, req);
  if (!file) return Response.json({ error: "invalid path" }, { status: 422 });
  const headers = mediaHeaders(file.mime ?? mime);
  if (requestedView(req).download) headers["content-disposition"] = "attachment";
  return (await streamFile(req, organizationId, file, headers)) ?? missing();
}
