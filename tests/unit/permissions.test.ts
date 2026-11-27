import { describe, expect, it } from "vitest";
import { normalizarRol, puede, type ContextoPropiedad } from "@/server/permisos/policy";

describe("normalizarRol", () => {
  it.each([
    ["owner", "administrador"],
    ["admin", "administrador"],
    ["administrador", "administrador"],
    ["member", "asesor"],
    ["asesor", "asesor"],
  ] as const)("normaliza %s a %s", (entrada, esperado) => {
    expect(normalizarRol(entrada)).toBe(esperado);
  });

  it("rechaza roles desconocidos", () => {
    expect(normalizarRol("superuser")).toBeNull();
    expect(normalizarRol("")).toBeNull();
  });
});

describe("puede", () => {
  const admin = { userId: "u_admin", role: "owner" };
  const asesor = { userId: "u_asesor", role: "member" };
  const activa: ContextoPropiedad = { estado: "activa", asignadoAUserId: null };
  const asignada: ContextoPropiedad = { estado: "borrador", asignadoAUserId: "u_asesor" };

  it("permite al administrador las acciones de dominio; la ruta sigue imponiendo tenant", () => {
    expect(puede(admin, "borrar", "propiedad")).toBe(true);
    expect(puede(admin, "asignar", "usuario")).toBe(true);
  });

  it("permite al asesor ver propiedades activas aunque no estén asignadas", () => {
    expect(puede(asesor, "ver", "propiedad", activa)).toBe(true);
  });

  it("permite ver y editar una propiedad propia asignada", () => {
    expect(puede(asesor, "ver", "propiedad", asignada)).toBe(true);
    expect(puede(asesor, "editar", "propiedad", asignada)).toBe(true);
  });

  it("deniega operaciones sobre inmuebles ajenos o sin contexto de servidor", () => {
    expect(puede(asesor, "ver", "propiedad", { ...asignada, asignadoAUserId: "u_otro" })).toBe(false);
    expect(puede(asesor, "editar", "propiedad", activa)).toBe(false);
    expect(puede(asesor, "editar", "propiedad")).toBe(false);
  });

  it("deniega al asesor asignar, borrar y operar otros recursos aún no especificados", () => {
    expect(puede(asesor, "asignar", "propiedad", asignada)).toBe(false);
    expect(puede(asesor, "borrar", "propiedad", asignada)).toBe(false);
    expect(puede(asesor, "ver", "reporte")).toBe(false);
  });

  it("deniega roles desconocidos", () => {
    expect(puede({ userId: "u", role: "superuser" }, "ver", "propiedad", activa)).toBe(false);
  });
});
