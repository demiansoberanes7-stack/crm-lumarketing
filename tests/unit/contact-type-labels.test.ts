import { describe, expect, it } from "vitest";
import {
  CONTACT_TYPES,
  CONTACT_TYPE_PIPELINES,
  contactTypeForPipeline,
  contactTypeOptions,
  DEFAULT_CONTACT_TYPE_LABELS,
  normalizeContactTypeLabels,
  toContactType,
} from "@/lib/contact-type-labels";
import { isPipeline } from "@/lib/pipeline";

describe("etiquetas de tipo de contacto por organización", () => {
  it("acepta las etiquetas editables y normaliza espacios", () => {
    expect(normalizeContactTypeLabels({ cliente: " Cliente en venta ", prospecto: "  Exclusiva  ", renta: " Arrendamiento " })).toEqual({
      cliente: "Cliente en venta",
      prospecto: "Exclusiva",
      renta: "Arrendamiento",
    });
  });

  it("conserva Cliente y Prospecto como valores predeterminados seguros", () => {
    expect(normalizeContactTypeLabels({ cliente: " ", prospecto: "" })).toEqual(DEFAULT_CONTACT_TYPE_LABELS);
    expect(normalizeContactTypeLabels(null)).toEqual(DEFAULT_CONTACT_TYPE_LABELS);
    expect(normalizeContactTypeLabels({ cliente: "Exclusiva", prospecto: "Venta" }).renta).toBe("Renta");
  });

  it("cada tipo tiene un pipeline de sistema propio y los demás no son un tipo", () => {
    expect(new Set(Object.values(CONTACT_TYPE_PIPELINES)).size).toBe(CONTACT_TYPES.length);
    for (const type of CONTACT_TYPES) {
      expect(isPipeline(CONTACT_TYPE_PIPELINES[type])).toBe(true);
      expect(contactTypeForPipeline(CONTACT_TYPE_PIPELINES[type])).toBe(type);
    }
    expect(contactTypeForPipeline("a-medida")).toBeNull();
    expect(toContactType("desconocido")).toBe("prospecto");
  });

  it("el desplegable ofrece los tres tipos con el nombre del negocio", () => {
    const labels = { cliente: "Exclusiva", prospecto: "Venta", renta: "Arrendamiento" };
    expect(contactTypeOptions(labels).map((option) => option.label)).toEqual(["Venta", "Exclusiva", "Arrendamiento"]);
  });
});
