import { describe, expect, it } from "vitest";
import { canAccessAssignedRecord, canManageTeam } from "@/lib/auth/team-roles";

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
