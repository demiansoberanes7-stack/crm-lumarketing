import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";

const { encryptMock } = vi.hoisted(() => ({
  encryptMock: vi.fn((value: string) => ({
    cipher: Buffer.from(value).toString("base64"),
    iv: "test-iv",
    tag: "test-tag",
  })),
}));

vi.mock("@/lib/crypto", () => ({ encryptSecret: encryptMock }));

import { buildCleanupFileArchive, CleanupAttachmentError } from "@/server/data-cleanup-files";

let mediaRoot: string | null = null;
const originalMediaDir = process.env.MEDIA_DIR;
afterEach(async () => {
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
  mediaRoot = null;
  if (originalMediaDir === undefined) delete process.env.MEDIA_DIR;
  else process.env.MEDIA_DIR = originalMediaDir;
});

describe("respaldo de adjuntos de limpieza", () => {
  it("archiva documentos no-imagen, excluye imágenes y prepara su eliminación local", async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "crm-cleanup-media-"));
    process.env.MEDIA_DIR = mediaRoot;
    await mkdir(join(mediaRoot, "org_1", "docs"), { recursive: true });
    await writeFile(join(mediaRoot, "org_1", "photo.png"), Buffer.from("image bytes"));
    await writeFile(join(mediaRoot, "org_1", "docs", "invoice.pdf"), Buffer.from("pdf bytes"));
    await writeFile(join(mediaRoot, "org_1", "docs", "agreement.pdf"), Buffer.from("agreement bytes"));

    const archive = await buildCleanupFileArchive("org_1", {
      mediaAssets: [
        { id: "image_1", storagePath: "photo.png", mimeType: "image/png" },
        { id: "media_1", storagePath: "docs/invoice.pdf", mimeType: "application/pdf", fileName: "invoice.pdf" },
      ],
      expedienteDocuments: [
        { id: "doc_1", storagePath: "docs/agreement.pdf", mimeType: "application/pdf", name: "agreement.pdf" },
      ],
    });

    expect(archive.ciphertext).not.toBeNull();
    expect(archive.manifest).toMatchObject({ fileCount: 2, omittedCount: 1 });
    expect(archive.pathsToDelete).toHaveLength(3);
    const archiveBase64 = Buffer.from(archive.ciphertext!, "base64").toString("utf8");
    const entries = unzipSync(new Uint8Array(Buffer.from(archiveBase64, "base64")));
    expect(Object.keys(entries)).toContain("MANIFEST.json");
    expect(Object.keys(entries).some((name) => name.endsWith("invoice.pdf"))).toBe(true);
    expect(Object.keys(entries).some((name) => name.endsWith("agreement.pdf"))).toBe(true);
    expect(Object.keys(entries).some((name) => name.endsWith("photo.png"))).toBe(false);
    const manifestEntry = entries["MANIFEST.json"];
    expect(manifestEntry).toBeDefined();
    const manifest = JSON.parse(new TextDecoder().decode(manifestEntry!)) as Array<{ status: string }>;
    expect(manifest.some((entry) => entry.status === "imagen_excluida")).toBe(true);
  });

  it("cancela la limpieza si falta un adjunto local no-imagen", async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "crm-cleanup-media-"));
    process.env.MEDIA_DIR = mediaRoot;

    await expect(buildCleanupFileArchive("org_1", {
      expedienteDocuments: [{ id: "missing", storagePath: "falta.pdf", mimeType: "application/pdf" }],
    })).rejects.toBeInstanceOf(CleanupAttachmentError);
  });
});
