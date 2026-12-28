import { describe, expect, it } from "vitest";
import { EMPTY_NAV_PREFERENCES } from "@/config/nav";
import { isFrontDoor, quickActionsFor } from "@/lib/quick-start";

const ids = (over: Partial<Parameters<typeof quickActionsFor>[0]> = {}) =>
  quickActionsFor({ role: "owner", navPreferences: EMPTY_NAV_PREFERENCES, agenda: false, landingEnabled: false, ...over }).map((action) => action.id);

describe("accesos rápidos al abrir el CRM", () => {
  it("administración ve las tres opciones aunque la página esté apagada", () => {
    expect(ids()).toEqual(["inventario", "prospecto", "compartir"]);
    expect(ids({ role: "admin" })).toEqual(["inventario", "prospecto", "compartir"]);
  });

  it("un asesor comparte solo si la página está encendida", () => {
    expect(ids({ role: "member" })).toEqual(["inventario", "prospecto"]);
    expect(ids({ role: "member", landingEnabled: true })).toEqual(["inventario", "prospecto", "compartir"]);
  });

  it("respeta los módulos ocultos y los que no son para ese rol", () => {
    expect(ids({ navPreferences: { ...EMPTY_NAV_PREFERENCES, hidden: ["/catalog"] } })).toEqual(["prospecto"]);
    const soloAdministracion = { ...EMPTY_NAV_PREFERENCES, roleVisibility: { "/prospectos": "admin" as const } };
    expect(ids({ role: "member", navPreferences: soloAdministracion })).toEqual(["inventario"]);
    expect(ids({ navPreferences: { ...EMPTY_NAV_PREFERENCES, hidden: ["/catalog", "/prospectos"] } })).toEqual([]);
  });

  it("solo la entrada cuenta como abrir el CRM", () => {
    const at = (pathname: string, search = "", hash = "") => isFrontDoor({ pathname, search, hash });
    expect(at("/dashboard")).toBe(true);
    expect(at("/inicio")).toBe(true);
    expect(at("/inbox", "?contact=ct_1")).toBe(false);
    expect(at("/dashboard", "?periodo=7d")).toBe(false);
    expect(at("/dashboard/reporte")).toBe(false);
  });
});
