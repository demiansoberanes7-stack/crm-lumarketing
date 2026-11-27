import { describe, expect, it } from "vitest";
import {
  calculateDossierCompleteness,
  canEditProperty,
  filterProperties,
  formatMXN,
  getVisibleModules,
  hasPermission,
  moveLeadStage,
  scopeLeadsByRole,
} from "@/lib/crm/crmLogic";
import {
  INITIAL_DOSSIERS,
  INITIAL_LEADS,
  INITIAL_PROPERTIES,
  INITIAL_ROLE_PERMISSIONS,
} from "@/lib/crm/mockData";

describe("crmLogic (Inmobiliaria Lumark)", () => {
  it("formatMXN formatea pesos mexicanos correctamente", () => {
    expect(formatMXN(12850000)).toBe("$12,850,000 MXN");
    expect(formatMXN(68000)).toBe("$68,000 MXN");
    expect(formatMXN(4600000, true)).toBe("$4.60M MXN");
  });

  it("RBAC diferencia privilegios entre Administrador y Asesor", () => {
    expect(hasPermission(INITIAL_ROLE_PERMISSIONS, "administrador", "roles", "view")).toBe(true);
    expect(hasPermission(INITIAL_ROLE_PERMISSIONS, "asesor", "roles", "view")).toBe(false);
    expect(hasPermission(INITIAL_ROLE_PERMISSIONS, "asesor", "reportes", "view")).toBe(false);
    expect(hasPermission(INITIAL_ROLE_PERMISSIONS, "asesor", "propiedades", "edit")).toBe(true);

    const adminModules = getVisibleModules(INITIAL_ROLE_PERMISSIONS, "administrador");
    const asesorModules = getVisibleModules(INITIAL_ROLE_PERMISSIONS, "asesor");
    expect(adminModules).toContain("roles");
    expect(asesorModules).not.toContain("roles");
    expect(asesorModules).toContain("propiedades");
  });

  it("canEditProperty permite al Administrador todo y restringe al Asesor a sus propiedades asignadas", () => {
    const carlosProp = INITIAL_PROPERTIES.find((p) => p.advisorId === "adv-carlos")!;
    const valeriaProp = INITIAL_PROPERTIES.find((p) => p.advisorId === "adv-valeria")!;

    expect(canEditProperty(carlosProp, "administrador", "adv-admin", INITIAL_ROLE_PERMISSIONS)).toBe(true);
    expect(canEditProperty(valeriaProp, "administrador", "adv-admin", INITIAL_ROLE_PERMISSIONS)).toBe(true);
    expect(canEditProperty(carlosProp, "asesor", "adv-carlos", INITIAL_ROLE_PERMISSIONS)).toBe(true);
    expect(canEditProperty(valeriaProp, "asesor", "adv-carlos", INITIAL_ROLE_PERMISSIONS)).toBe(false);
  });

  it("filterProperties filtra por ciudad, tipo y oculta borradores ajenos para Asesores", () => {
    const allTijuana = filterProperties(
      INITIAL_PROPERTIES,
      {
        query: "",
        operation: "Venta",
        type: "Casa",
        city: "Tijuana",
        neighborhood: "Todas",
        status: "Todos",
        advisorId: "Todos",
        sortBy: "price-desc",
      },
      "administrador",
      "adv-admin"
    );
    expect(allTijuana.length).toBe(2);
    expect(allTijuana[0]?.id).toBe("prop-101");

    // Borrador pertenece a adv-carlos; adv-valeria no debe verlo
    const valeriaVisible = filterProperties(
      INITIAL_PROPERTIES,
      {
        query: "Villa del Mar",
        operation: "Todas",
        type: "Todos",
        city: "Todas",
        neighborhood: "Todas",
        status: "Todos",
        advisorId: "Todos",
        sortBy: "recent",
      },
      "asesor",
      "adv-valeria"
    );
    expect(valeriaVisible.length).toBe(0);
  });

  it("scopeLeadsByRole y moveLeadStage actualizan las etapas del pipeline", () => {
    const carlosLeads = scopeLeadsByRole(INITIAL_LEADS, "asesor", "adv-carlos");
    expect(carlosLeads.every((l) => l.advisorId === "adv-carlos")).toBe(true);

    const updated = moveLeadStage(
      INITIAL_LEADS,
      "lead-1",
      "Perdido",
      "Carlos Mendoza",
      "El comprador pausó inversión"
    );
    const moved = updated.find((l) => l.id === "lead-1")!;
    expect(moved.stage).toBe("Perdido");
    expect(moved.lossReason).toBe("El comprador pausó inversión");
    expect(moved.history[0]?.event).toContain("Perdido");
  });

  it("calculateDossierCompleteness calcula el porcentaje de expedientes", () => {
    const first = calculateDossierCompleteness(INITIAL_DOSSIERS[0]!);
    expect(first.approved).toBe(3);
    expect(first.total).toBe(4);
    expect(first.percentage).toBe(75);
  });
});

