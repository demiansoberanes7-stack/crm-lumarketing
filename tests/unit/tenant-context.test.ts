import { describe, expect, it } from "vitest";
import {
  resolveBusinessContext,
  TenantContextError,
} from "@/lib/tenant/context";

const session = {
  userId: "user_1",
  organizationId: "org_1",
  role: "owner",
};

const membership = { organizationId: "org_1", role: "owner" };

describe("contexto empresarial centralizado", () => {
  it("acceso autorizado: resuelve empresa, usuario, membresía y permisos desde la sesión", () => {
    const ctx = resolveBusinessContext({ session, membership });

    expect(ctx.organizationId).toBe("org_1");
    expect(ctx.userId).toBe("user_1");
    expect(ctx.membership).toEqual(membership);
    expect(ctx.can("contacts:read", { assigned: true })).toBe(true);
    expect(ctx.can("settings:write")).toBe(true);
  });

  it("el rol de la membresía en BD manda sobre el claim de la sesión", () => {
    const ctx = resolveBusinessContext({
      session: { ...session, role: "owner" },
      membership: { organizationId: "org_1", role: "member" },
    });

    expect(ctx.role).toBe("member");
    expect(ctx.can("contacts:read", { assigned: true })).toBe(true);
    expect(ctx.can("contacts:read")).toBe(false);
    expect(ctx.can("settings:write")).toBe(false);
  });

  it("rechaza un organizationId distinto enviado por el frontend", () => {
    expect(() =>
      resolveBusinessContext({
        session,
        membership,
        requestedOrganizationId: "org_2",
      })
    ).toThrowError(expect.objectContaining({
      code: "cross_organization",
      message: expect.stringContaining("empresa activa"),
    }));
  });

  it("acepta el mismo organizationId realmente activo sin cambiar la fuente", () => {
    const ctx = resolveBusinessContext({
      session,
      membership,
      requestedOrganizationId: "org_1",
    });
    expect(ctx.organizationId).toBe("org_1");
  });

  it("acceso cruzado: membresía de otra empresa no habilita la empresa de la sesión", () => {
    expect(() =>
      resolveBusinessContext({
        session,
        membership: { organizationId: "org_2", role: "owner" },
      })
    ).toThrowError(expect.objectContaining({ code: "no_membership" }));
  });

  it("sin membresía vigente no hay contexto", () => {
    expect(() => resolveBusinessContext({ session, membership: null })).toThrowError(
      expect.objectContaining({ code: "no_membership" })
    );
  });

  it("sin sesión o sin empresa activa no hay contexto", () => {
    expect(() => resolveBusinessContext({ session: null, membership })).toThrowError(
      expect.objectContaining({ code: "unauthorized" })
    );
    expect(() =>
      resolveBusinessContext({
        session: { ...session, organizationId: "" },
        membership,
      })
    ).toThrowError(expect.objectContaining({ code: "unauthorized" }));
  });

  it("los errores llevan el estado HTTP que debe devolver la API", () => {
    try {
      resolveBusinessContext({ session, membership, requestedOrganizationId: "org_2" });
      expect.unreachable("debió rechazar la empresa ajena");
    } catch (error) {
      expect(error).toBeInstanceOf(TenantContextError);
      expect((error as TenantContextError).status).toBe(403);
    }
  });
});
