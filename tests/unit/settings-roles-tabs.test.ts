import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const nav = readFileSync(
  path.join(RAIZ, "src", "components", "settings", "settings-nav.tsx"),
  "utf8"
);
const roles = readFileSync(
  path.join(RAIZ, "src", "components", "settings", "roles-permissions-client.tsx"),
  "utf8"
);

describe("Ajustes unificado", () => {
  it("agrupa General, Roles y Permisos y el resto de secciones", () => {
    expect(nav).toContain('label: "General"');
    expect(nav).toContain('label: "Roles y Permisos"');
    expect(nav).toContain('label: "Conexiones"');
    expect(nav).toContain('label: "Operación"');
    expect(nav).toContain('{ href: "/settings/roles", label: "Roles y Permisos" }');
    expect(nav).toContain("data-settings-group={group.label}");
  });

  it("la matriz de permisos conserva los dos roles existentes", () => {
    expect(roles).toContain("data-roles-matrix");
    expect(roles).toContain("owner: true");
    expect(roles).toContain("member: false");
  });
});
