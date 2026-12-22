import { describe, expect, it } from "vitest";
import type { Dossier, Property } from "@/types/crm";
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

  it("usa todas las asignaciones y publicaciones para permisos y filtros", () => {
    const base = INITIAL_PROPERTIES[0]!;
    const multi: Property = {
      ...base,
      advisorId: "legacy-otro",
      assignments: [
        { userId: "user_real", name: "Asesor real", assignedAt: base.createdAt },
        { userId: "user_second", name: "Segundo asesor", assignedAt: base.createdAt },
      ],
      listings: [
        { id: "sale", operation: "Venta", priceCents: 100_000_000, currency: "MXN", status: "retirada", createdAt: base.createdAt },
        { id: "rent", operation: "Renta", priceCents: 250_000_000, currency: "USD", status: "activa", createdAt: base.createdAt },
      ],
    };

    expect(canEditProperty(multi, "asesor", "user_second", INITIAL_ROLE_PERMISSIONS)).toBe(true);
    const rental = filterProperties([multi], {
      query: "", operation: "Renta", type: "Todos", city: "Todas", neighborhood: "Todas",
      status: "Todos", advisorId: "user_real", currency: "USD", minPrice: 2_000_000, maxPrice: 3_000_000, sortBy: "price-asc",
    }, "asesor", "user_real");
    expect(rental.map((property) => property.id)).toEqual([multi.id]);

    const wrongCurrency = filterProperties([multi], {
      query: "", operation: "Todas", type: "Todos", city: "Todas", neighborhood: "Todas",
      status: "Todos", advisorId: "Todos", currency: "MXN", minPrice: 2_000_000, sortBy: "recent",
    }, "administrador", "admin");
    expect(wrongCurrency).toEqual([]);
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
    const statuses: Dossier["documents"][number]["status"][] = ["Aprobado", "Aprobado", "Aprobado", "En revisión"];
    const dossier: Dossier = {
      id: "expd_test",
      scope: "Propiedad",
      title: "Fixture de prueba",
      relatedName: "Propiedad de prueba",
      propertyId: "prop_test",
      contractId: null,
      contactId: null,
      advisorId: "asesor_test",
      advisorName: "Asesor de prueba",
      status: "abierto",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      documents: statuses.map((status, index) => ({
        id: `edoc_test_${index}`,
        expedienteId: "expd_test",
        name: `Documento ${index + 1}`,
        category: "Adicional",
        status,
        mimeType: "application/pdf",
        sizeBytes: 1024,
        notes: null,
        uploaderName: "Asesor de prueba",
        reviewedAt: null,
        uploadedAt: "2026-01-01T00:00:00.000Z",
        responsible: "Asesor de prueba",
        fileSize: "1.0 KB",
        events: [],
      })),
    };
    const first = calculateDossierCompleteness(dossier);
    expect(first.approved).toBe(3);
    expect(first.total).toBe(4);
    expect(first.percentage).toBe(75);
  });
});

