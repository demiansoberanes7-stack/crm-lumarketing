import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("Asesores = miembros del equipo", () => {
  it("la fuente única de asesores son los miembros de la organización", () => {
    const api = read("src", "app", "api", "members", "route.ts");
    const service = read("src", "server", "projects", "members.ts");
    expect(api).toContain("listProjectMembers(session.organizationId)");
    expect(service).toContain("from(schema.member).innerJoin(schema.user");
    expect(service).toContain("scoped(schema.member.organizationId, organizationId)");
  });

  it("inventario toma el asesor del equipo y lo conserva en la ficha", () => {
    const catalog = read("src", "components", "catalog", "catalog-client.tsx");
    expect(catalog).toContain('fetch("/api/members")');
    expect(catalog).toContain("members.map((member) =>");
    expect(catalog).toContain("member.name || member.email");
    expect(catalog).toContain('id="prod-asesor"');
    expect(catalog).toContain("asesorId: member?.userId ?? \"\"");
    expect(catalog).toContain('asesorId: "asesorId"');
  });

  it("pipeline filtra y asigna con los miembros del equipo", () => {
    const board = read("src", "components", "pipeline", "pipeline-client.tsx");
    const drawer = read("src", "components", "pipeline", "lead-drawer.tsx");
    expect(board).toContain('fetch("/api/members")');
    expect(board).toContain("members.find((member) => member.userId === lead.contact.assignedUserId)");
    expect(board).toContain("advisors.map((member) => member.name || member.email)");
    expect(board).toContain("members={advisors}");
    expect(drawer).toContain("<MemberPicker");
    expect(drawer).toContain("/api/contacts/${contactId}");
  });

  it("la bandeja filtra conversaciones por asesor y permite asignarlo", () => {
    const dto = read("src", "lib", "types.ts");
    const query = read("src", "server", "inbox", "queries.ts");
    const list = read("src", "components", "inbox", "conversation-list.tsx");
    const panel = read("src", "components", "inbox", "contact-panel.tsx");
    const client = read("src", "components", "inbox", "inbox-client.tsx");
    expect(dto).toContain("assignedUserId?: string | null");
    expect(query).toContain("assignedUserId: contact.assignedUserId");
    expect(list).toContain('fetch("/api/members")');
    expect(list).toContain('c.contact.assignedUserId === advisor');
    expect(panel).toContain("<MemberPicker");
    expect(client).toContain("onAssignmentChanged");
  });

  it("tareas, ofertas, expedientes, rentas, agenda y contactos ya usan el mismo equipo", () => {
    for (const file of [
      ["components", "tasks", "tasks-client.tsx"],
      ["components", "offers", "offers-client.tsx"],
      ["components", "expedientes", "expedientes-client.tsx"],
      ["components", "settings", "roles-permissions-client.tsx"],
      ["components", "contacts", "contacts-client.tsx"],
    ]) {
      const source = read("src", ...file);
      expect(source).toMatch(/\/api\/members|\/api\/settings\/team|MemberPicker/);
    }
    const agenda = read("src", "components", "agenda", "agenda-form.tsx");
    expect(agenda).toContain("MemberPicker");
    const rentas = read("src", "components", "finance", "rentas-client.tsx");
    expect(rentas).toContain("MemberPicker");
    const newContact = read("src", "components", "contacts", "new-contact-dialog.tsx");
    expect(newContact).toContain("MemberPicker");
  });

  it("no se agregan columnas ni tablas de asesores", () => {
    const journal = read("drizzle", "meta", "_journal.json");
    expect(journal).toContain("0102_modulo_insumos_instructivos");
    expect(journal).not.toContain("asesor");
    const schema = read("src", "lib", "db", "schema.ts");
    expect(schema).not.toMatch(/asesor_id|advisor_name/);
  });
});
