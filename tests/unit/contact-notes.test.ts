import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("notas de clientes como historial", () => {
  it("agrega cada nota como una fila independiente y lee en orden cronológico", () => {
    const route = leer("src", "app", "api", "contacts", "[id]", "notes", "route.ts");
    expect(route).toContain("export const POST");
    expect(route).toContain("tx.insert(schema.contactNote)");
    expect(route).toContain("asc(schema.contactNote.createdAt)");
  });

  it("el editor separa el compositor del historial y no vuelve a guardar un bloque acumulado", () => {
    const client = leer("src", "components", "contacts", "contacts-client.tsx");
    expect(client).toContain("Agregar nota");
    expect(client).toContain("Historial de notas");
    expect(client).toContain("noteHistory.map");
    expect(client).not.toContain("{ name: name.trim(), notes, estado: tipo }");
  });
});
