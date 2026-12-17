import { describe, expect, it } from "vitest";
import { PERMISSION_MATRIX } from "@/lib/auth/permissions";
import {
  authorizeContact,
  authorizeResource,
  authorizationScope,
} from "@/lib/auth/resource-access";
import { resolveBusinessContext } from "@/lib/tenant/context";

function ctxFor(role: string, userId = "user_1", organizationId = "org_1") {
  return resolveBusinessContext({
    session: { userId, organizationId, role },
    membership: { organizationId, role },
  });
}

const own = { organizationId: "org_1", assignedUserId: "user_1" };
const other = { organizationId: "org_1", assignedUserId: "user_2" };

describe("autorización de recursos con roles existentes", () => {
  it("no altera la matriz: member conserva contacts:read/write/access y sigue sin settings:write", () => {
    expect(PERMISSION_MATRIX.member.has("contacts:read")).toBe(true);
    expect(PERMISSION_MATRIX.member.has("contacts:write")).toBe(true);
    expect(PERMISSION_MATRIX.member.has("contacts:access")).toBe(true);
    expect(PERMISSION_MATRIX.member.has("settings:write")).toBe(false);
  });

  it("owner/admin pueden leer, crear, actualizar y eliminar cualquier contacto", () => {
    for (const role of ["owner", "admin"]) {
      const ctx = ctxFor(role, "user_1");
      expect(authorizeContact(ctx, "read", other)).toEqual({ allowed: true });
      expect(authorizeContact(ctx, "create", other)).toEqual({ allowed: true });
      expect(authorizeContact(ctx, "update", other)).toEqual({ allowed: true });
      expect(authorizeContact(ctx, "delete", other)).toEqual({ allowed: true });
    }
  });

  it("member autorizado: puede leer y actualizar su contacto, crear asignado a sí mismo", () => {
    const ctx = ctxFor("member");
    expect(authorizeContact(ctx, "read", own)).toEqual({ allowed: true });
    expect(authorizeContact(ctx, "update", own)).toEqual({ allowed: true });
    expect(authorizeContact(ctx, "create", own)).toEqual({ allowed: true });
  });

  it("member no autorizado: no puede leer ni actualizar el contacto de otro", () => {
    const ctx = ctxFor("member");
    expect(authorizeContact(ctx, "read", other)).toMatchObject({
      allowed: false,
      code: "not_assigned",
    });
    expect(authorizeContact(ctx, "update", other)).toMatchObject({
      allowed: false,
      code: "not_assigned",
    });
  });

  it("member no puede crear contactos asignados a otro", () => {
    const decision = authorizeContact(
      ctxFor("member"),
      "create",
      other,
      "No puedes asignar clientes a otro asesor."
    );
    expect(decision).toMatchObject({
      allowed: false,
      code: "not_assigned",
      message: "No puedes asignar clientes a otro asesor.",
    });
  });

  it("member no puede reasignar ni eliminar, aunque el contacto sea suyo", () => {
    const ctx = ctxFor("member");
    expect(
      authorizeResource(ctx, {
        permission: "contacts:write",
        resource: own,
        managersOnly: true,
      })
    ).toMatchObject({ allowed: false, code: "forbidden" });
    expect(authorizeContact(ctx, "delete", own)).toMatchObject({
      allowed: false,
      code: "forbidden",
    });
  });

  it("un recurso de otra empresa se rechaza incluso para owner", () => {
    const decision = authorizeContact(ctxFor("owner"), "read", {
      organizationId: "org_2",
      assignedUserId: "user_1",
    });
    expect(decision).toMatchObject({ allowed: false, code: "cross_organization" });
  });

  it("alcance de listas: todo para admin, asignados para member, denegado para rol sin permiso", () => {
    expect(authorizationScope(ctxFor("owner"), "contacts:read")).toEqual({ mode: "all" });
    expect(authorizationScope(ctxFor("member"), "contacts:read")).toEqual({ mode: "assigned" });
    expect(authorizationScope(ctxFor("guest"), "contacts:read")).toEqual({ mode: "denied" });
  });
});
