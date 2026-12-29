import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { encryptSecret } from "@/lib/crypto";
import { resolveMediaFile, withinOrganization } from "@/server/media-path";

const IMAGE_EXTENSIONS = new Set([
  "avif", "bmp", "gif", "heic", "heif", "jpeg", "jpg", "png", "svg", "tif", "tiff", "webp",
]);
const FILE_TABLES = new Set(["mediaAssets", "expedienteDocuments", "productImage", "productImages", "contactNoteAttachment"]);
const MAX_ARCHIVE_FILES = 500;
const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;

export class CleanupAttachmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CleanupAttachmentError";
  }
}

export type CleanupFileArchive = {
  ciphertext: string | null;
  iv: string | null;
  tag: string | null;
  manifest: { fileCount: number; totalBytes: number; omittedCount: number };
  pathsToDelete: string[];
};

function isImage(row: Record<string, unknown>, storagePath: string): boolean {
  const mime = typeof row.mimeType === "string" ? row.mimeType.split(";")[0]!.trim().toLowerCase() : "";
  const extension = storagePath.split("/").at(-1)?.split(".").pop()?.toLowerCase() ?? "";
  return mime.startsWith("image/") || IMAGE_EXTENSIONS.has(extension);
}

function safeName(value: unknown): string {
  const name = typeof value === "string" ? basename(value) : "archivo";
  return name.replace(/[^\w.\- ]/g, "_").slice(0, 160) || "archivo";
}

/**
 * Captures non-image files referenced by deleted rows. Missing declared local
 * files fail the backup and therefore prevent the deletion, unless the caller
 * accepts them with `allowMissing` (nothing is lost: the file is already gone).
 * Remote-only media
 * are represented by their encrypted database metadata; this code never fetches
 * external URLs while performing destructive cleanup.
 */
export async function buildCleanupFileArchive(
  organizationId: string,
  records: Record<string, unknown[]>,
  options: { allowMissing?: boolean } = {}
): Promise<CleanupFileArchive> {
  const files: Record<string, Uint8Array> = {};
  const manifest: Array<Record<string, unknown>> = [];
  const pathsToDelete: string[] = [];
  let totalBytes = 0;
  let fileCount = 0;

  for (const [table, values] of Object.entries(records)) {
    if (!FILE_TABLES.has(table)) continue;
    for (const rowValue of values) {
      if (!rowValue || typeof rowValue !== "object") continue;
      const row = rowValue as Record<string, unknown>;
      const rowId = typeof row.id === "string" ? row.id : "registro";
      const storagePath = typeof row.storagePath === "string" ? row.storagePath : null;
      if (!storagePath) {
        manifest.push({ table, id: rowId, status: "sin_archivo_local" });
        continue;
      }
      // Los adjuntos del chat guardan la ruta con el negocio delante: sin quitarlo
      // se buscaba `<negocio>/<negocio>/<archivo>`, que nunca existe.
      const absolutePath = resolveMediaFile(organizationId, ...withinOrganization(organizationId, storagePath).split("/"));
      if (!absolutePath) {
        throw new CleanupAttachmentError(`Ruta de adjunto inválida en ${table} (${rowId}). No se borró ningún dato.`);
      }
      pathsToDelete.push(absolutePath);

      if (table === "productImage" || table === "productImages" || isImage(row, storagePath)) {
        manifest.push({ table, id: rowId, status: "imagen_excluida" });
        continue;
      }

      let bytes: Buffer;
      try {
        bytes = await readFile(absolutePath);
      } catch (error) {
        if (options.allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") {
          manifest.push({ table, id: rowId, status: "archivo_ya_no_existe" });
          continue;
        }
        throw new CleanupAttachmentError(`Falta un adjunto local de ${table} (${rowId}). No se borró ningún dato.`);
      }
      if (fileCount >= MAX_ARCHIVE_FILES || totalBytes + bytes.length > MAX_ARCHIVE_BYTES) {
        throw new CleanupAttachmentError("Los adjuntos exceden el límite del respaldo. No se borró ningún dato.");
      }

      const entryName = `documentos/${table}/${safeName(rowId)}-${safeName(row.fileName ?? row.name ?? storagePath)}`;
      files[entryName] = new Uint8Array(bytes);
      fileCount += 1;
      totalBytes += bytes.length;
      manifest.push({
        table,
        id: rowId,
        path: entryName,
        mimeType: typeof row.mimeType === "string" ? row.mimeType : "application/octet-stream",
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        status: "incluido",
      });
    }
  }

  if (manifest.length === 0) {
    return { ciphertext: null, iv: null, tag: null, manifest: { fileCount: 0, totalBytes: 0, omittedCount: 0 }, pathsToDelete };
  }

  files["MANIFEST.json"] = strToU8(JSON.stringify(manifest, null, 2));
  const archive = zipSync(files, { level: 6 });
  const encrypted = encryptSecret(Buffer.from(archive).toString("base64"));
  return {
    ciphertext: encrypted.cipher,
    iv: encrypted.iv,
    tag: encrypted.tag,
    manifest: { fileCount, totalBytes, omittedCount: manifest.length - fileCount },
    pathsToDelete,
  };
}
