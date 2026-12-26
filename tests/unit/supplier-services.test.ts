import { describe, expect, it } from "vitest";
import { serializeSupplierService } from "@/server/supplier-services";
import { schema } from "@/lib/db";

const service = {
  id: "sps_1",
  organizationId: "org_1",
  supplierId: "sup_1",
  kind: "servicio",
  unit: null,
  materialId: null,
  title: "Instalación",
  description: "Instalación estándar",
  costCents: 10_000,
  profitPercentBps: 2_500,
  currency: "MXN",
  active: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
} satisfies typeof schema.supplierService.$inferSelect;

describe("servicios de proveedores", () => {
  it("calcula la ganancia como porcentaje sobre el costo y su precio sugerido", () => {
    expect(serializeSupplierService(service, true)).toMatchObject({
      costCents: 10_000,
      profitPercentBps: 2_500,
      profitCents: 2_500,
      suggestedPriceCents: 12_500,
    });
  });

  it("oculta costo, porcentaje y ganancia a los asesores, pero conserva precio sugerido", () => {
    expect(serializeSupplierService(service, false)).toMatchObject({
      costCents: null,
      profitPercentBps: null,
      profitCents: null,
      suggestedPriceCents: 12_500,
    });
  });

  it("un insumo lleva su unidad y no lleva ganancia", () => {
    expect(serializeSupplierService({ ...service, kind: "insumo", unit: "kg", profitPercentBps: 0 }, true)).toMatchObject({
      kind: "insumo", unit: "kg", costCents: 10_000, profitCents: 0,
    });
  });
});
