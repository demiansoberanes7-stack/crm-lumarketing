import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("notas de clientes como historial", () => {
  it("agrega cada nota como una fila independiente y lee en orden cronológico", () => {
    const route = leer("src", "app", "api", "contacts", "[id]", "notes", "route.ts");
    expect(route).toContain("export const POST");
    const repo = leer("src", "modules", "contacts", "infrastructure", "contact-note-repository.ts");
    expect(repo).toContain("tx.insert(schema.contactNote)");
    expect(repo).toContain("asc(schema.contactNote.createdAt)");
  });

  it("registra notas desde la ficha, junto al historial, sin editar el contacto", () => {
    const client = leer("src", "components", "contacts", "contacts-client.tsx");
    expect(client).toContain("Registrar nota");
    expect(client).toContain("Historial de notas");
    expect(client).toContain("noteHistory.map");
    expect(client).toContain('data-contact-note-history');
    expect(client).not.toContain('id="edit-note"');
    expect(client).not.toContain("{ name: name.trim(), notes, estado: tipo }");
  });
});
