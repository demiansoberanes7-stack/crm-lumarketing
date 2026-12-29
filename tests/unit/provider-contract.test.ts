import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDERS, PROVIDER_IDS, providerDefinition } from "@/lib/providers/catalog";
import { incidentState, sortIncidents, type Incident } from "@/lib/providers/monitor";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const files = (dir: string): string[] => readdirSync(path.join(ROOT, dir), { withFileTypes: true, recursive: true })
  .filter((item) => item.isFile() && /\.tsx?$/.test(item.name)).map((item) => path.relative(ROOT, path.join(item.parentPath, item.name)));

/** Los únicos que llaman a `fetch` sin pasar por el registro, con su razón. */
const ALLOWED = new Set([
  "src/server/providers/fetch.ts", // la puerta misma
  "src/server/keep-awake.ts", // el CRM se visita a sí mismo
  "src/server/dev/wa-mock-inbound.ts", // simulador de pruebas
  "src/server/voice/zernio-media.ts", // archivo público en un dominio que cambia; ya valida la dirección
  "src/lib/intel-jobs-client.ts", // navegador
  "src/lib/remembered.ts", // navegador
]);

describe("contrato de proveedores", () => {
  it("todo lo que sale a internet pasa por providerFetch", () => {
    const loose = [...files("src/server"), ...files("src/lib"), ...files("src/app/api")]
      .filter((file) => !file.startsWith("src/app/api/dev/") && !ALLOWED.has(file))
      .filter((file) => /(?<![\w.`"'$])fetch\(/.test(readFileSync(path.join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")));
    expect(loose, "Usa providerFetch (src/server/providers/fetch.ts) y declara el proveedor en src/lib/providers/catalog.ts").toEqual([]);
  });

  it("cada proveedor registrado se usa en el código y está documentado", () => {
    const code = [...files("src/server"), ...files("src/lib"), ...files("src/app/api")].filter((file) => !file.endsWith("providers/catalog.ts")).map((file) => readFileSync(path.join(ROOT, file), "utf8")).join("\n");
    const docs = readFileSync(path.join(ROOT, "docs/integraciones.md"), "utf8");
    for (const id of PROVIDER_IDS) {
      expect(code, id).toContain(`"${id}"`);
      expect(docs, id).toContain(`\`${id}\``);
    }
  });

  it("un canal de mensajes nunca cambia solo de proveedor", () => {
    for (const id of PROVIDER_IDS) if (PROVIDERS[id].category === "mensajeria") expect(providerDefinition(id).contingency, id).toBe("manual");
  });

  it("ordena los incidentes y los da por resueltos solo si no vuelven en un día", () => {
    const now = Date.parse("2026-12-29T12:00:00Z");
    expect(incidentState(now - 60_000, now)).toBe("abierto");
    expect(incidentState(now - 5 * 3_600_000, now)).toBe("en_observacion");
    expect(incidentState(now - 25 * 3_600_000, now)).toBe("resuelto");
    const item = (key: string, state: Incident["state"], severity: Incident["severity"]): Incident => ({ key, state, severity, service: "", description: "", impact: "", action: "", href: null, firstAt: "", lastAt: "", count: 1 });
    expect(sortIncidents([item("a", "resuelto", "critica"), item("b", "abierto", "media"), item("c", "abierto", "critica")]).map(({ key }) => key)).toEqual(["c", "b", "a"]);
  });
});
