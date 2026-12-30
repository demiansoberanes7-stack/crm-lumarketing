import { describe, expect, it } from "vitest";
import { DEFAULT_AGENT_FICHA_FIELDS } from "@/lib/agent-config";
import { missingQuestions, profilingMessage, propertyAmenities, withPropertyFields } from "@/lib/property-profiling";
import { QUESTIONS } from "@/lib/lead-questions";
import { renderProductCard } from "@/server/ai/product-card";

const sale = { caracteristicas: { Operación: "Venta" } };
const rent = { caracteristicas: { Operación: "Renta" } };
const casa = {
  tipo: "inmueble", name: "Casa Sol", price: 170_000_000, currency: "MXN", stock: null, websiteUrl: null,
  shortDescription: "Casa de 2 recámaras por Infonavit", description: "Texto larguísimo", longDescription: null,
  caracteristicas: { Amenidades: "Alberca, Seguridad 24/7\nPatio, alberca,Patio", Propietario: "Bárbara", Asesor: "Axel" },
};

describe("lo que la IA manda de una propiedad", () => {
  it("es la descripción para envío automático con sus amenidades, sin nada interno", () => {
    expect(renderProductCard(casa)).toBe("*Casa Sol*\nPrecio: $1,700,000.00\n\nCasa de 2 recámaras por Infonavit\n\nAmenidades:\n• Alberca\n• Seguridad 24/7\n• Patio");
  });

  it("sin esa descripción usa la larga; sin amenidades no deja el título suelto", () => {
    expect(renderProductCard({ ...casa, shortDescription: " ", caracteristicas: null })).toBe("*Casa Sol*\nPrecio: $1,700,000.00\n\nTexto larguísimo");
  });

  it("un producto conserva su ficha de siempre", () => {
    expect(renderProductCard({ ...casa, tipo: "producto" })).toContain("Disponibilidad: Consultar disponibilidad");
  });
});

describe("preguntas para conocer al cliente", () => {
  const texts = (ficha: Record<string, unknown>, shown: Parameters<typeof missingQuestions>[1]) => missingQuestions(ficha, shown).map((question) => question.text).join(" ");

  it("una casa en venta: pago primero, y no pregunta zona ni cuál le gustó", () => {
    expect(missingQuestions({}, [sale])[0]?.text).toMatch(/Infonavit/);
    expect(texts({}, [sale])).not.toMatch(/zona|interesó|comprar o rentar/);
  });

  it("en renta no habla de créditos y pregunta el presupuesto al mes", () => {
    expect(texts({}, [rent, rent])).toMatch(/al mes/);
    expect(texts({}, [rent, rent])).not.toMatch(/Infonavit/);
    expect(texts({}, [sale, rent])).toMatch(/comprar o rentar/);
  });

  it("manda dos por mensaje, sin repetir lo que sabe ni lo que ya preguntó", () => {
    const first = profilingMessage({ presupuesto: "2,000,000" }, [sale], []);
    expect(first.match(/•/g)).toHaveLength(2);
    expect(first).not.toMatch(/presupuesto/);
    const second = profilingMessage({ presupuesto: "2,000,000" }, [sale], [first]);
    expect(second).toMatch(/visitarla/);
    expect(profilingMessage({ presupuesto: "2,000,000" }, [sale], [first, second])).toBe("");
  });

  it("guarda con las mismas claves que el formulario público y respeta las del negocio", () => {
    const fields = withPropertyFields(DEFAULT_AGENT_FICHA_FIELDS, true);
    const keys = fields.map((field) => field.key);
    for (const question of Object.values(QUESTIONS)) expect(keys).toContain(question.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(withPropertyFields(DEFAULT_AGENT_FICHA_FIELDS, false)).toBe(DEFAULT_AGENT_FICHA_FIELDS);
  });

  it("lee las amenidades aunque el nombre venga sin acentos o en mayúsculas", () => {
    expect(propertyAmenities({ caracteristicas: { AMENIDADES: "• Gym • Roof" } })).toEqual(["Gym", "Roof"]);
    expect(propertyAmenities({})).toEqual([]);
  });
});
