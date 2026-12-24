import { describe, expect, it } from "vitest";
import { canAccessAssignedRecord, canChangeRole, canManageTeam } from "@/lib/auth/team-roles";

describe("roles de equipo y acceso a registros asignados", () => {
  it("reserva administración a owner y admin", () => {
    expect(canManageTeam("owner")).toBe(true);
    expect(canManageTeam("admin")).toBe(true);
    expect(canManageTeam("member")).toBe(false);
    expect(canManageTeam("unknown")).toBe(false);
  });

  it("permite a asesores únicamente sus registros actualmente asignados", () => {
    expect(canAccessAssignedRecord("member", "u1", "u1", null)).toBe(true);
    expect(canAccessAssignedRecord("member", "u1", null, "u1")).toBe(false);
    expect(canAccessAssignedRecord("member", "u1", "u2", "u2")).toBe(false);
    expect(canAccessAssignedRecord("member", "u1", null, null)).toBe(false);
  });

  it("permite al equipo administrativo acceder a cualquier registro de su organización", () => {
    expect(canAccessAssignedRecord("admin", "u1", "u2", "u2")).toBe(true);
    expect(canAccessAssignedRecord("owner", "u1", null, null)).toBe(true);
  });
});

describe("cambio de rol", () => {
  const owner = { userId: "u_owner", role: "owner" };
  const admin = { userId: "u_admin", role: "admin" };
  const otherAdmin = { userId: "u_admin2", role: "admin" };
  const member = { userId: "u_member", role: "member" };

  it("el propietario nombra y quita administradores", () => {
    expect(canChangeRole(owner, member)).toBe(true);
    expect(canChangeRole(owner, admin)).toBe(true);
  });

  it("un administrador nombra, pero no le quita el cargo a otro", () => {
    expect(canChangeRole(admin, member)).toBe(true);
    expect(canChangeRole(admin, otherAdmin)).toBe(false);
  });

  it("nadie toca al propietario ni su propio rol, y un miembro no cambia nada", () => {
    expect(canChangeRole(admin, owner)).toBe(false);
    expect(canChangeRole(owner, owner)).toBe(false);
    expect(canChangeRole(admin, admin)).toBe(false);
    expect(canChangeRole(member, { userId: "u_x", role: "member" })).toBe(false);
  });
});
