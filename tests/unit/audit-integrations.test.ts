import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("integración de auditoría empresarial", () => {
  it("registra cambios de contactos con el actor y sin datos sensibles", () => {
    const source = [
      "src/modules/contacts/application/create-contact.ts",
      "src/modules/contacts/application/update-contact.ts",
      "src/modules/contacts/application/delete-contact.ts",
    ]
      .map(read)
      .join("\n");
    expect(source).toContain('action: "contact.created"');
    expect(source).toContain('action: "contact.updated"');
    expect(source).toContain('action: "contact.deleted"');
    expect(source).toContain("changedFields: Object.keys(set)");
    expect(source).not.toContain("metadata: { notes:");
  });

  it("registra movimientos de etapa desde la puerta única", () => {
    const source = read("src/server/leads/stage-history.ts");
    expect(source).toContain('action: "lead.stage_changed"');
    expect(source).toContain("resourceType: \"lead\"");
    expect(source).toContain("fromStageName");
    expect(source).toContain("toStageName");
  });

  it("registra altas y bajas de permisos de equipo sin correo ni contraseña", () => {
    const source = read("src/app/api/settings/team/route.ts");
    expect(source).toContain('action: "permission.member_added"');
    expect(source).toContain('action: "permission.member_removed"');
    const metadataLines = source
      .split("\n")
      .filter((line) => line.includes("metadata:"))
      .join("\n");
    expect(metadataLines).not.toMatch(/password|email/i);
  });
});
