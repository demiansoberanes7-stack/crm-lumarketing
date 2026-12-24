import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("Expedientes: lectura y alta recuperables", () => {
  it("prepara las tablas antes de leer o crear expedientes", () => {
    const route = leer("src", "app", "api", "expedientes", "route.ts");
    const schema = leer("src", "server", "expedientes", "schema.ts");
    expect(route.match(/await ensureExpedientesSchema\(\)/g)).toHaveLength(2);
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS expediente (");
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS expediente_documento (");
  });

  it("un error al cargar contratos o clientes no bloquea el alta ni el resto del historial", () => {
    const client = leer("src", "components", "expedientes", "expedientes-client.tsx");
    expect(client).toContain('setCreateError(data?.error?.message ?? "No se pudo crear el expediente.")');
    expect(client).toContain('setError("No se pudo leer la lista de expedientes.")');
    expect(client).not.toContain("No se pudieron leer: contratos");
    expect(client).toContain("setDossiers((data.dossiers ?? []).sort(");
    // Tras el alta vuelve a leer el listado completo.
    expect(client.match(/await loadDossiers\(\);/g)).toHaveLength(1);
  });
});
