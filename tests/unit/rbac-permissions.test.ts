import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ROLE_PERMISSIONS,
  MODULE_IDS,
  PERMISSION_ACTIONS,
  ROLE_IDS,
  cloneDefaultRolePermissions,
  normalizeRolePermissions,
  toggleRolePermission,
} from "@/lib/crm/permissions";
import {
  normalizarRol,
  puede,
  tienePermiso,
  type ContextoPropiedad,
} from "@/server/permisos/policy";
import type { ModulePermission, RolePermissionsMatrix } from "@/types/crm";

const db = vi.hoisted(() => ({
  rows: [] as unknown[],
  error: null as unknown,
}));

// Conserva el esquema real para que `scoped()` construya su SQL, pero nunca
// instancia el cliente Postgres: la cadena de lectura es un doble en memoria.
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: async () => {
          if (db.error !== null) throw db.error;
          return db.rows;
        },
      }),
    }),
  }),
}));

import { getRolePermissions } from "@/server/permisos/service";

function modulePermission(value: boolean): ModulePermission {
  return { view: value, create: value, edit: value, delete: value, assign: value };
}

function matrixWithAllPermissions(value: boolean): RolePermissionsMatrix {
  const matrix = cloneDefaultRolePermissions();
  for (const role of ROLE_IDS) {
    for (const moduleId of MODULE_IDS) {
      matrix[role][moduleId] = modulePermission(value);
    }
  }
  return matrix;
}

describe("matriz de permisos", () => {
  it("clona los defaults sin compartir objetos anidados", () => {
    const original = structuredClone(DEFAULT_ROLE_PERMISSIONS);
    const first = cloneDefaultRolePermissions();
    const second = cloneDefaultRolePermissions();

    expect(first).toEqual(original);
    expect(first).not.toBe(DEFAULT_ROLE_PERMISSIONS);
    expect(first.administrador).not.toBe(DEFAULT_ROLE_PERMISSIONS.administrador);
    expect(first.administrador.dashboard).not.toBe(DEFAULT_ROLE_PERMISSIONS.administrador.dashboard);

    first.asesor.propiedades.view = false;
    first.administrador.dashboard.assign = false;

    expect(DEFAULT_ROLE_PERMISSIONS).toEqual(original);
    expect(second).toEqual(original);
  });

  it("normaliza las acciones para que dependan de view sin mutar la entrada", () => {
    const matrix = cloneDefaultRolePermissions();
    matrix.asesor.propiedades = { ...modulePermission(true), view: false };
    matrix.asesor.reportes = modulePermission(true);

    const normalized = normalizeRolePermissions(matrix);

    expect(normalized.asesor.propiedades).toEqual(modulePermission(false));
    expect(normalized.asesor.reportes).toEqual(modulePermission(true));
    expect(normalized.administrador).toEqual(DEFAULT_ROLE_PERMISSIONS.administrador);
    expect(matrix.asesor.propiedades).toEqual({ ...modulePermission(true), view: false });
    expect(normalizeRolePermissions(normalized)).toEqual(normalized);
  });

  it("apaga todas las acciones al desactivar view", () => {
    const matrix = cloneDefaultRolePermissions();
    matrix.administrador.propiedades = modulePermission(true);
    const original = structuredClone(matrix);

    const next = toggleRolePermission(matrix, "administrador", "propiedades", "view");

    expect(next.administrador.propiedades).toEqual(modulePermission(false));
    expect(matrix).toEqual(original);
  });

  it.each(["create", "edit", "delete", "assign"] as const)(
    "enciende view al activar la acción %s",
    (action) => {
      const matrix = cloneDefaultRolePermissions();
      matrix.asesor.roles = modulePermission(false);

      const next = toggleRolePermission(matrix, "asesor", "roles", action);

      expect(next.asesor.roles).toEqual({
        view: true,
        create: action === "create",
        edit: action === "edit",
        delete: action === "delete",
        assign: action === "assign",
      });
      expect(matrix.asesor.roles).toEqual(modulePermission(false));
    },
  );
});

describe("política de autorización", () => {
  it.each([
    ["owner", "administrador"],
    ["admin", "administrador"],
    ["administrador", "administrador"],
    ["member", "asesor"],
    ["asesor", "asesor"],
    [" OWNER ", "administrador"],
    [" AdMiN ", "administrador"],
    [" MeMbEr ", "asesor"],
  ] as const)("normaliza el rol %s a %s", (role, esperado) => {
    expect(normalizarRol(role)).toBe(esperado);
  });

  it("deniega roles inválidos y sesiones sin usuario", () => {
    expect(normalizarRol("superuser")).toBeNull();
    expect(normalizarRol("")).toBeNull();
    expect(tienePermiso({ userId: "u", role: "superuser" }, "dashboard", "view")).toBe(false);
    expect(
      puede(
        { userId: "u", role: "superuser" },
        "ver",
        "propiedad",
        { estado: "activa", asignadoAUserId: null },
      ),
    ).toBe(false);
    expect(tienePermiso({ userId: "", role: "admin" }, "dashboard", "view")).toBe(false);
  });

  it("permite al owner omitir una matriz que deniega todo", () => {
    const owner = {
      userId: "u_owner",
      role: " owner ",
      permissions: matrixWithAllPermissions(false),
    };

    for (const moduleId of MODULE_IDS) {
      for (const action of PERMISSION_ACTIONS) {
        expect(tienePermiso(owner, moduleId, action)).toBe(true);
      }
    }
    expect(puede(owner, "editar", "propiedad")).toBe(true);
  });

  it("respeta concesiones y denegaciones de la matriz efectiva del asesor", () => {
    const matrix = cloneDefaultRolePermissions();
    matrix.asesor.propiedades.create = true;
    matrix.asesor.reportes = modulePermission(true);
    matrix.asesor.agenda.view = false;
    const permissions = normalizeRolePermissions(matrix);
    const asesor = { userId: "u_asesor", role: "member", permissions };

    expect(tienePermiso(asesor, "propiedades", "create")).toBe(true);
    expect(puede(asesor, "crear", "propiedad")).toBe(true);
    expect(tienePermiso(asesor, "reportes", "view")).toBe(true);
    expect(puede(asesor, "ver", "reporte")).toBe(true);
    expect(tienePermiso(asesor, "agenda", "view")).toBe(false);
    expect(tienePermiso(asesor, "propiedades", "delete")).toBe(false);
    expect(tienePermiso(asesor, "roles", "view")).toBe(false);
    expect(tienePermiso({ userId: "u_asesor", role: "member" }, "reportes", "view")).toBe(false);
  });

  describe("reglas de propiedad para asesor con view/edit concedidos", () => {
    const permissions = cloneDefaultRolePermissions();
    permissions.asesor.propiedades = {
      view: true,
      create: false,
      edit: true,
      delete: false,
      assign: false,
    };
    const asesor = { userId: "u_asesor", role: "asesor", permissions };
    const activa: ContextoPropiedad = { estado: "activa", asignadoAUserId: null };
    const borradorAjeno: ContextoPropiedad = {
      estado: "borrador",
      asignadoAUserId: "u_otro",
    };

    it.each(["propiedad", "foto", "etiqueta"] as const)(
      "mantiene el contexto de asignación para ver/editar %s",
      (recurso) => {
        expect(puede(asesor, "ver", recurso, activa)).toBe(true);
        expect(puede(asesor, "ver", recurso, borradorAjeno)).toBe(false);
        expect(
          puede(asesor, "ver", recurso, {
            estado: "borrador",
            asignadoAUserId: "u_asesor",
          }),
        ).toBe(true);
        expect(
          puede(asesor, "editar", recurso, {
            estado: "borrador",
            asignadoAUserId: "u_asesor",
          }),
        ).toBe(true);
        expect(puede(asesor, "editar", recurso, activa)).toBe(false);
        expect(puede(asesor, "ver", recurso)).toBe(false);
        expect(puede(asesor, "editar", recurso)).toBe(false);
      },
    );

    it.each(["borrador", "apartada", "vendida", "rentada", "retirada"] as const)(
      "deniega ver una propiedad %s no asignada",
      (estado) => {
        expect(
          puede(asesor, "ver", "propiedad", { estado, asignadoAUserId: "u_otro" }),
        ).toBe(false);
      },
    );

    it.each(["borrador", "apartada", "vendida", "rentada", "retirada", "activa"] as const)(
      "permite ver y editar una propiedad %s asignada",
      (estado) => {
        const propiedad = { estado, asignadoAUserId: "u_asesor" };
        expect(puede(asesor, "ver", "propiedad", propiedad)).toBe(true);
        expect(puede(asesor, "editar", "propiedad", propiedad)).toBe(true);
      },
    );

    it("la asignación no sustituye un permiso de módulo denegado", () => {
      const denied = cloneDefaultRolePermissions();
      denied.asesor.propiedades = modulePermission(false);
      const sesion = { ...asesor, permissions: denied };
      const asignada = { estado: "activa", asignadoAUserId: "u_asesor" } as const;

      expect(puede(sesion, "ver", "propiedad", asignada)).toBe(false);
      expect(puede(sesion, "editar", "propiedad", asignada)).toBe(false);
    });
  });
});

describe("getRolePermissions", () => {
  beforeEach(() => {
    db.rows = [];
    db.error = null;
  });

  it.each([
    ["directo", { code: "42P01", message: "relation does not exist" }],
    ["anidado en cause", { cause: { cause: { code: "42P01" } } }],
  ])("devuelve defaults no persistidos ante 42P01 %s", async (_origen, error) => {
    db.error = error;

    const snapshot = await getRolePermissions("org_1");

    expect(snapshot).toEqual({
      matrix: DEFAULT_ROLE_PERMISSIONS,
      persisted: false,
      updatedAt: null,
    });
    expect(snapshot.matrix).not.toBe(DEFAULT_ROLE_PERMISSIONS);
  });

  it("propaga errores distintos de tabla ausente", async () => {
    const error = { code: "42501", message: "permission denied" };
    db.error = error;

    await expect(getRolePermissions("org_1")).rejects.toBe(error);
  });
});
