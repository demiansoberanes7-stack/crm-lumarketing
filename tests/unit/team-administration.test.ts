import { describe, expect, it } from "vitest";
import { canManageTeam, teamRoleLabel } from "@/lib/auth/team-roles";
import { readFileSync } from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");

describe("administración del equipo", () => {
  it("reserva administración de equipo a propietario y administrador", () => {
    expect(canManageTeam("owner")).toBe(true);
    expect(canManageTeam("admin")).toBe(true);
    expect(canManageTeam("member")).toBe(false);
    expect(teamRoleLabel("admin")).toBe("Administrador");
  });

  it("protege el API y limita los roles asignables al crear una cuenta", () => {
    const route = readFileSync(path.join(RAIZ, "src", "app", "api", "settings", "team", "route.ts"), "utf8");
    const page = readFileSync(path.join(RAIZ, "src", "app", "(app)", "settings", "roles", "page.tsx"), "utf8");
    const team = readFileSync(path.join(RAIZ, "src", "components", "settings", "team-client.tsx"), "utf8");
    expect(route).toContain("canManageTeam(session.role)");
    expect(route).toContain('z.enum(["member", "admin"])');
    expect(route).toContain("role: body.data.role");
    expect(page).toContain("canManageTeam(session.role)");
    expect(team).toContain('<option value="admin">Administrador</option>');
    expect(team).toContain("{m.canDelete && (");
  });
});
