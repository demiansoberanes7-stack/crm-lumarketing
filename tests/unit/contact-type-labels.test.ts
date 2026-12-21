import { describe, expect, it } from "vitest";
import { DEFAULT_CONTACT_TYPE_LABELS, normalizeContactTypeLabels } from "@/lib/contact-type-labels";

describe("etiquetas de tipo de contacto por organización", () => {
  it("acepta las etiquetas editables y normaliza espacios", () => {
    expect(normalizeContactTypeLabels({ cliente: " Cliente en venta ", prospecto: "  Exclusiva  " })).toEqual({
      cliente: "Cliente en venta",
      prospecto: "Exclusiva",
    });
  });

  it("conserva Cliente y Prospecto como valores predeterminados seguros", () => {
    expect(normalizeContactTypeLabels({ cliente: " ", prospecto: "" })).toEqual(DEFAULT_CONTACT_TYPE_LABELS);
    expect(normalizeContactTypeLabels(null)).toEqual(DEFAULT_CONTACT_TYPE_LABELS);
  });
});
