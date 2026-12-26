import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { leftoversRequestSchema } from "@/lib/data-leftovers";
import { buildCleanupFileArchive, CleanupAttachmentError } from "@/server/data-cleanup-files";

vi.mock("@/lib/crypto", () => ({ encryptSecret: (value: string) => ({ cipher: value, iv: "iv", tag: "tag" }) }));

const rows = (ids: string[]) => ({ kind: "rows", category: "contacts", ids });
const accepts = (value: unknown) => leftoversRequestSchema.safeParse(value).success;

describe("datos borrados que siguen guardados", () => {
  it("solo borra con la palabra exacta y una selección explícita", () => {
    expect(accepts({ action: "delete", target: rows(["ct_1"]), confirmation: "BORRAR" })).toBe(true);
    expect(accepts({ action: "delete", target: rows(["ct_1"]), confirmation: "borrar" })).toBe(false);
    expect(accepts({ action: "delete", target: rows(["ct_1"]) })).toBe(false);
    expect(accepts({ action: "delete", target: rows([]), confirmation: "BORRAR" })).toBe(false);
    expect(accepts({ action: "preview", target: rows(["ct_1", "ct_1"]) })).toBe(false);
  });

  it("no acepta categorías arbitrarias ni otro negocio en la petición", () => {
    expect(accepts({ action: "preview", target: { kind: "rows", category: "payments", ids: ["x"] } })).toBe(false);
    expect(accepts({ action: "preview", target: { ...rows(["ct_1"]), organizationId: "org_2" } })).toBe(false);
  });

  it("lo ya eliminado se borra sin respaldo externo; lo vigente sí lo exige", () => {
    const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    expect(source("src/app/api/admin/data-leftovers/route.ts")).not.toContain("requireVerifiedBackupBeforeCleanup");
    expect(source("src/server/data-leftovers.ts")).toContain("insertCleanupBackup(tx");
    expect(source("src/app/api/admin/data-cleanup/route.ts")).toContain("await requireVerifiedBackupBeforeCleanup()");
  });

  it("un adjunto que ya no está en disco solo se tolera si se pide", async () => {
    const previous = process.env.MEDIA_DIR;
    const dir = await mkdtemp(join(tmpdir(), "leftovers-"));
    process.env.MEDIA_DIR = dir;
    try {
      const records = { mediaAssets: [{ id: "ma_1", storagePath: "ma_1", mimeType: "application/pdf" }] };
      await expect(buildCleanupFileArchive("org_1", records)).rejects.toBeInstanceOf(CleanupAttachmentError);
      const archive = await buildCleanupFileArchive("org_1", records, { allowMissing: true });
      expect(archive.manifest).toMatchObject({ fileCount: 0, omittedCount: 1 });
    } finally {
      if (previous === undefined) delete process.env.MEDIA_DIR; else process.env.MEDIA_DIR = previous;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
