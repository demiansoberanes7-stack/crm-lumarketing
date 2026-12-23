import { describe, expect, it } from "vitest";
import { panelModules, recentMonths } from "@/server/connect/panel";

const admin = { role: "owner", scope: "admin" } as const;
const advisor = { role: "member", scope: "advisor" } as const;

describe("panel de WordPress", () => {
  it("solo administración recibe finanzas, aunque el módulo sea visible para asesores", () => {
    const prefs = { hidden: [], roleVisibility: { "/balance": "all" as const } };
    expect(panelModules(prefs, admin).finance).toBe(true);
    expect(panelModules(prefs, advisor).finance).toBe(false);
  });

  it("omite una vista solo cuando el dueño ocultó todas sus pantallas", () => {
    expect(panelModules({ hidden: ["/pipeline"], roleVisibility: {} }, admin).leads).toBe(true);
    expect(panelModules({ hidden: ["/pipeline", "/contacts", "/catalog"], roleVisibility: {} }, admin)).toMatchObject({ leads: false, inventory: false, work: true });
  });

  it("los meses de la gráfica cruzan el cambio de año", () => {
    expect(recentMonths("2027-01-15", 3)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});
