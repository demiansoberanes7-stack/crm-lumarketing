import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { selectKnowledge, splitKnowledge } from "@/lib/copilot-knowledge";
import { deleteKnowledge, KnowledgeLimitError, listKnowledge, readKnowledge, saveKnowledge } from "@/server/copilot-knowledge";

describe("conocimiento .md del asistente", () => {
  it("parte por títulos y no pierde texto largo", () => {
    expect(splitKnowledge("# Uno\ntexto\n# Dos\notro")).toEqual(["# Uno\ntexto", "# Dos\notro"]);
    expect(splitKnowledge("x".repeat(4000)).join("")).toHaveLength(4000);
  });
  it("si no cabe todo, elige lo que se preguntó", () => {
    const filler = Array.from({ length: 30 }, (_, i) => `# Relleno ${i}\n${"palabra ".repeat(120)}`).join("\n");
    const text = selectKnowledge([{ name: "a.md", content: `${filler}\n# Garantía\nLa garantía dura doce meses.` }], "¿Cuánto dura la garantia?", 3000);
    expect(text).toContain("doce meses");
    expect(text.length).toBeLessThanOrEqual(3000);
  });

  let dir: string;
  const previous = process.env.MEDIA_DIR;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "kd-")); process.env.MEDIA_DIR = dir; });
  afterEach(async () => { process.env.MEDIA_DIR = previous; await rm(dir, { recursive: true, force: true }); });

  it("cada negocio tiene los suyos y el mismo nombre reemplaza", async () => {
    await saveKnowledge("org_a", "precios.md", "uno");
    await saveKnowledge("org_a", "precios.md", "dos");
    expect((await readKnowledge("org_a")).map((document) => document.content)).toEqual(["dos"]);
    expect(await listKnowledge("org_b")).toEqual([]);
    expect(await deleteKnowledge("org_b", (await listKnowledge("org_a"))[0]!.id)).toBe(false);
    expect(await deleteKnowledge("org_a", "../../otro")).toBe(false);
    expect(await readdir(join(dir, "org_a", "copilot"))).toHaveLength(1);
  });
  it("no pasa de diez y rechaza un negocio con ruta", async () => {
    for (let i = 0; i < 10; i += 1) await saveKnowledge("org_a", `${i}.md`, "x");
    await expect(saveKnowledge("org_a", "once.md", "x")).rejects.toBeInstanceOf(KnowledgeLimitError);
    await expect(listKnowledge("../org_a")).rejects.toThrow();
  });
});
