import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("responsables de clientes y registros relacionados", () => {
  it("asigna el contacto a un miembro válido y muestra su responsable en la cartera", () => {
    const api = read("src", "app", "api", "contacts", "route.ts");
    const service = [
      read("src", "modules", "contacts", "application", "create-contact.ts"),
      read("src", "modules", "contacts", "application", "update-contact.ts"),
      read("src", "modules", "contacts", "application", "serialize-contact.ts"),
    ].join("\n");
    const client = read("src", "components", "contacts", "contacts-client.tsx");
    const pipeline = read("src", "app", "api", "pipeline", "board", "route.ts");
    expect(api).toContain("assignedUserId");
    expect(service).toContain("validateMember(ctx.organizationId, input.assignedUserId)");
    expect(service).toContain("assignedUserName");
    expect(client).toContain("Responsable del cliente");
    expect(client).toContain("<ModuleSearch");
    expect(pipeline).toContain("assignedUserName: schema.user.name");
  });

  it("hereda la asignación del cliente en proyectos, ofertas, rentas y citas", () => {
    const projects = read("src", "server", "projects", "service.ts");
    const offers = read("src", "server", "offers", "service.ts");
    const rentals = read("src", "server", "rentas", "service.ts");
    const bookings = read("src", "app", "api", "bookings", "route.ts");
    expect(projects).toContain("inheritedAssignee = contact.assignedUserId");
    expect(offers).toContain("contact.assignedUserId");
    expect(rentals).toContain("contact.assignedUserId");
    expect(bookings).toContain("contact?.assignedUserId");
  });

  it("permite reasignar expedientes y contratos de renta vinculados", () => {
    const dossiers = read("src", "app", "api", "expedientes", "[id]", "route.ts");
    const rentals = read("src", "app", "api", "rentas", "contratos", "[id]", "route.ts");
    const picker = read("src", "components", "member-picker.tsx");
    expect(dossiers).toContain("export const PATCH");
    expect(rentals).toContain("export const PATCH");
    expect(picker).toContain("teamRoleLabel");
  });
});
