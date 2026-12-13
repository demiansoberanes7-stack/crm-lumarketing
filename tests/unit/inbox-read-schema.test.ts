import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("lectura de hilos de la bandeja", () => {
  it("repara las columnas de transcripción antes de consultar media_asset", () => {
    const schema = read("src", "server", "read-schema.ts");
    const queries = read("src", "server", "inbox", "queries.ts");

    expect(schema).toContain("ALTER TABLE media_asset ADD COLUMN IF NOT EXISTS transcript text");
    expect(schema).toContain("ALTER TABLE media_asset ADD COLUMN IF NOT EXISTS transcription_status varchar(20)");
    expect(queries).toContain("export async function getConversation(");
    expect(queries).toContain("export async function listMessages(");
    expect(queries.match(/await ensureReadSchema\(\);/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
