import { describe, expect, it } from "vitest";
import { matchesSegment, type SegmentDefinition, type SegmentRow } from "@/lib/segments";

const row: SegmentRow = {
  id: "ct_1",
  name: "Juan Pérez",
  phone: "5215512345678",
  estado: "cliente",
  customerStatus: "activo",
  source: "referido",
  medium: "red_social",
  priority: "alta",
  stageName: "Negociación",
  amountCents: 150000,
  assignedUserId: "u_1",
  archived: false,
  isDraft: false,
};

const definition: SegmentDefinition = {
  name: "Clientes en negociación",
  entity: "contacts",
  match: "all",
  rules: [
    { id: "r1", field: "estado", operator: "equals", value: "cliente" },
    { id: "r2", field: "stageName", operator: "contains", value: "negocia" },
  ],
};

describe("segmentación dinámica", () => {
  it("respeta reglas ALL/ANY", () => {
    expect(matchesSegment(row, definition)).toBe(true);
    expect(matchesSegment(row, { ...definition, match: "any" })).toBe(true);
    expect(matchesSegment(row, { ...definition, match: "any", rules: [{ id: "x", field: "estado", operator: "equals", value: "prospecto" }] })).toBe(false);
  });

  it("normaliza acentos en contains y compara montos", () => {
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "name", operator: "contains", value: "juan perez" }] })).toBe(true);
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "amountCents", operator: "gt", value: "1,000" }] })).toBe(true);
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "amountCents", operator: "lt", value: 1000 }] })).toBe(false);
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "amountCents", operator: "gt", value: 1500 }] })).toBe(false);
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "amountCents", operator: "equals", value: "1500" }] })).toBe(true);
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "amountCents", operator: "not_equals", value: "1500" }] })).toBe(false);
    expect(matchesSegment({ ...row, archived: false }, { ...definition, rules: [{ id: "x", field: "archived", operator: "equals", value: "false" }] })).toBe(true);
    expect(matchesSegment({ ...row, archived: true }, { ...definition, rules: [{ id: "x", field: "archived", operator: "equals", value: "false" }] })).toBe(false);
  });

  it("maneja vacíos y booleanos", () => {
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "phone", operator: "is_not_empty" }] })).toBe(true);
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "archived", operator: "equals", value: false }] })).toBe(true);
    expect(matchesSegment(row, { ...definition, rules: [{ id: "x", field: "isDraft", operator: "equals", value: true }] })).toBe(false);
  });
});
