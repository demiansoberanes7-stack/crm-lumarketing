import { describe, expect, it } from "vitest";
import { readDistribution } from "@/lib/lead-distribution";
import { answersToFicha, budgetCents, checkAnswers, formAnswers, requestSchema, visibleQuestions } from "@/lib/lead-questions";
import { parseFormLead } from "@/lib/meta-form-lead";
import { matchesSegment, type SegmentRow } from "@/lib/segments";

const questions = readDistribution(undefined).page.questions;

describe("preguntas de la página pública", () => {
  it("solo pregunta lo que hace falta", () => {
    expect(visibleQuestions(questions, {})).not.toContain("recamaras");
    expect(visibleQuestions(questions, { tipo: "Casa" })).toContain("recamaras");
    expect(visibleQuestions(questions, { tipo: "Terreno" })).not.toContain("recamaras");
    expect(visibleQuestions(questions, { operacion: "Comprar", pago: "Con crédito" })).toContain("credito");
    // Cambió a renta: ni el pago ni el crédito que ya había contestado cuentan.
    expect(visibleQuestions(questions, { operacion: "Rentar", pago: "Con crédito", credito: "Infonavit" })).not.toContain("credito");
  });
  it("exige lo obligatorio y descarta lo que no se preguntó", () => {
    expect(checkAnswers(questions, {})).toMatchObject({ ok: false, fields: { operacion: expect.any(String), presupuesto: expect.any(String), zona: expect.any(String), plazo: expect.any(String) } });
    const result = checkAnswers(questions, { operacion: "Rentar", presupuesto: "15000", zona: "Centro", plazo: "Este mes", credito: "Infonavit" });
    expect(result).toEqual({ ok: true, answers: { operacion: "Rentar", presupuesto: "$15,000.00", zona: "Centro", plazo: "Este mes" } });
    if (result.ok) expect(answersToFicha(result.answers)).toEqual({ operacion: "Rentar", presupuesto: "$15,000.00", zona_interes: "Centro", plazo: "Este mes" });
  });
  it("rechaza opciones inventadas y montos que no son números", () => {
    expect(checkAnswers(questions, { operacion: "Regalar", presupuesto: "mucho", zona: "Centro", plazo: "Este mes" })).toMatchObject({ ok: false, fields: { operacion: "Elige una opción", presupuesto: "Escribe solo la cantidad" } });
  });
  it("la solicitud pide teléfono válido y permiso", () => {
    const input = { requestId: "0b0a1f5e-6f0a-4c1e-9b7e-0a4c8a3f0d11", name: "Ana", phone: "664 123 4567", consent: true, answers: {} };
    expect(requestSchema.parse(input).phone).toBe("526641234567");
    expect(requestSchema.safeParse({ ...input, phone: "123" }).success).toBe(false);
    expect(requestSchema.safeParse({ ...input, consent: false }).success).toBe(false);
    expect(requestSchema.safeParse({ ...input, answers: { otra: "x" } }).success).toBe(false);
  });
});

describe("respuestas de los formularios de Meta", () => {
  it("las guarda como datos y deja intacto lo que no reconoce", () => {
    const answers = [
      { name: "full_name", values: ["Ana Ruiz"] }, { name: "phone_number", values: ["+526641234567"] },
      { name: "¿buscas_comprar_o_rentar?", values: ["quiero_comprar"] }, { name: "¿qué_tipo_de_crédito_tienes?", values: ["crédito_infonavit"] },
      { name: "¿cuál_es_tu_presupuesto?", values: ["1.5 millones"] }, { name: "¿en_qué_zona?", values: ["Playas"] }, { name: "¿tienes_mascotas?", values: ["sí"] },
    ];
    const lead = parseFormLead(answers, { formName: "Casas", campaignName: "Enero", adName: "Video 1", platform: "ig" });
    expect(lead.ficha).toEqual({ operacion: "Comprar", tipo_credito: "Infonavit", presupuesto: "1.5 millones", zona_interes: "Playas", campaña: "Enero", anuncio: "Video 1", formulario: "Casas" });
    expect(lead.note).toContain("Tienes mascotas");
  });
  it("sin preguntas conocidas no inventa nada", () => {
    expect(formAnswers([{ name: "full_name", values: ["Ana"] }, { name: "email", values: ["a@b.mx"] }, { name: "city", values: ["Tijuana"] }])).toEqual({});
  });
});

describe("presupuesto en segmentos", () => {
  it.each([["$1,200,000.00", 120_000_000], ["1.5 millones", 150_000_000], ["800 mil", 80_000_000], ["2 mdp", 200_000_000], ["no sé", null], [null, null]])("%s", (value, cents) => {
    expect(budgetCents(value)).toBe(cents);
  });
  it("filtra por rango y por visita", () => {
    const row = { id: "1", name: "Ana", phone: null, estado: "prospecto", customerStatus: null, source: null, medium: null, priority: null, stageName: null, amountCents: null, assignedUserId: null, archived: false, isDraft: false, presupuesto: 150_000_000, visited: true } satisfies SegmentRow;
    const rules = [{ id: "a", field: "presupuesto" as const, operator: "gt" as const, value: "1,000,000" }, { id: "b", field: "visited" as const, operator: "equals" as const, value: "true" }];
    expect(matchesSegment(row, { name: "x", entity: "contacts", match: "all", rules })).toBe(true);
    expect(matchesSegment({ ...row, presupuesto: null }, { name: "x", entity: "contacts", match: "all", rules })).toBe(false);
  });
});
