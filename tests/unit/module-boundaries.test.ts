import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contactsModule } from "@/modules/contacts/public";

const root = path.resolve(process.cwd(), "src/modules/contacts");

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });
}

const files = tsFiles(root);
const sourceOf = (file: string) => readFileSync(file, "utf8");
const snake = (value: string) => value.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const owned = new Set((contactsModule.owns ?? []).map(snake));

describe("fronteras reales del módulo contacts", () => {
  it("domain no importa proveedores, HTTP ni otros módulos", () => {
    const domainFiles = files.filter((file) => file.includes(`${path.sep}domain${path.sep}`));
    expect(domainFiles.length).toBeGreaterThan(0);
    for (const file of domainFiles) {
      const imports = sourceOf(file)
        .split("\n")
        .filter((line) => line.startsWith("import "))
        .join("\n");
      expect(imports).not.toMatch(/@\/lib\/db|@\/server|@\/app|drizzle|@\/modules\//);
    }
  });

  it("solo infrastructure escribe tablas", () => {
    const writers = files.filter((file) =>
      /\.(insert|update|delete)\(schema\.[A-Za-z]+/.test(sourceOf(file))
    );
    for (const file of writers) {
      expect(file).toContain(`${path.sep}infrastructure${path.sep}`);
    }
  });

  it("no escribe tablas ajenas al manifiesto", () => {
    const writeTable = /\.(?:insert|update|delete)\(schema\.([A-Za-z]+)/g;
    const foreign = new Set<string>();
    for (const file of files) {
      const source = sourceOf(file);
      for (const match of source.matchAll(writeTable)) {
        const table = snake(match[1] ?? "");
        if (!owned.has(table)) foreign.add(table);
      }
    }
    expect([...foreign].sort()).toEqual(["business_event_outbox", "lead"]);
  });

  it("las escrituras de lead no tocan stage_id", () => {
    const leadWriters = files.filter((file) => /\.(insert|update|delete)\(schema\.lead/.test(sourceOf(file)));
    expect(leadWriters.length).toBeGreaterThan(0);
    for (const file of leadWriters) {
      expect(sourceOf(file)).not.toMatch(/stageId|stage_id/);
    }
  });

  it("public no expone filas de Drizzle ni repositorios", () => {
    const source = sourceOf(path.join(root, "public.ts"));
    expect(source).not.toMatch(/schema\.|getDb|ContactRepository|from "@\/lib\/db/);
  });
});
