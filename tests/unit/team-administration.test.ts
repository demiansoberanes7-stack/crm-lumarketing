import { describe, expect, it } from "vitest";
import { canManageTeam, teamRoleLabel } from "@/lib/auth/team-roles";
import { schema } from "@/lib/db";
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

  it("mantiene el correo editable y enlazado al estado que se envía al alta", () => {
    const team = readFileSync(path.join(RAIZ, "src", "components", "settings", "team-client.tsx"), "utf8");
    const route = readFileSync(path.join(RAIZ, "src", "app", "api", "settings", "team", "route.ts"), "utf8");
    expect(team).toContain('id="team-email"');
    expect(team).toContain('type="email"');
    expect(team).toContain('onChange={(e) => setEmail(e.target.value)}');
    expect(team).toContain('placeholder="nombre@empresa.com"');
    expect(team).toContain("JSON.stringify({ name, email, password: tempPassword, role })");
    expect(route).toContain('email: z.string().trim().email()');
  });

  it("mantiene el schema Better Auth de invitaciones en sincronía con la migración", () => {
    const migration = readFileSync(path.join(RAIZ, "drizzle", "0125_invitation_created_at.sql"), "utf8");
    expect(schema.invitation.createdAt).toBeDefined();
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "created_at" timestamp DEFAULT now() NOT NULL');
  });
});
