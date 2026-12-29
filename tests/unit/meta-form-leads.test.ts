import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ getDb: vi.fn(), schema: {} }));

import { MetaApiError } from "@/lib/meta/client";
import { isTestLead, parseFormLead, questionLabel } from "@/lib/meta-form-lead";
import { isPermanent } from "@/server/meta-leads/permanent";
import { buildFormLeadEvent, formLeadStageFor } from "@/server/meta-leads/events";

const context = { formName: "Casas Norte", campaignName: "Verano", adName: "Video 1", platform: "ig" };
const answer = (name: string, ...values: string[]) => ({ name, values });

describe("respuestas de un formulario de Meta", () => {
  it("saca nombre, teléfono con lada y correo", () => {
    const lead = parseFormLead([
      answer("full_name", "Ana Ruiz"), answer("phone_number", "+52 55 1234 5678"),
      answer("email", "Ana@Correo.mx"), answer("¿qué_zona_te_interesa?", "Del Valle", "Roma"),
    ], context);
    expect(lead).toMatchObject({ name: "Ana Ruiz", phone: "525512345678", email: "ana@correo.mx" });
    expect(lead.note).toContain("¿Qué zona te interesa?: Del Valle, Roma");
    expect(lead.note).toContain("Campaña: Verano");
    expect(lead.note).toContain("Plataforma: Instagram");
    expect(lead.ficha).toEqual({ email: "ana@correo.mx", zona_interes: "Del Valle, Roma", campaña: "Verano", anuncio: "Video 1", formulario: "Casas Norte" });
  });

  it("une nombre y apellido, y completa 10 dígitos con 52", () => {
    const lead = parseFormLead([answer("first_name", "Luis"), answer("last_name", "Paz"), answer("phone_number", "5512345678")], context);
    expect(lead).toMatchObject({ name: "Luis Paz", phone: "525512345678" });
  });

  it("no inventa teléfono ni correo", () => {
    const lead = parseFormLead([answer("email", "sin arroba"), answer("phone_number", "123")], { ...context, campaignName: null });
    expect(lead).toMatchObject({ name: "Sin nombre", phone: null, email: null });
    expect(lead.note).not.toContain("Campaña");
  });

  it("reconoce el envío de prueba de Meta", () => {
    const answers = [answer("full_name", "<test lead: dummy data for full_name>")];
    expect(isTestLead(answers)).toBe(true);
    expect(parseFormLead(answers, context).name).toBe("Prueba de Meta");
  });

  it("deja legibles las preguntas propias", () => {
    expect(questionLabel("cuál_es_tu_presupuesto")).toBe("Cuál es tu presupuesto");
    expect(questionLabel("EMAIL")).toBe("Correo");
  });
});

describe("avance que se le reporta a Meta", () => {
  const stages = [
    { id: "nuevo", kind: "open", position: 0 }, { id: "calificado", kind: "qualified", position: 1 },
    { id: "visita", kind: "open", position: 2 }, { id: "ganado", kind: "won", position: 3 }, { id: "perdido", kind: "lost", position: 4 },
  ];
  it.each([["nuevo", null], ["calificado", "calificado"], ["visita", "calificado"], ["ganado", "cliente"], ["perdido", null], ["otra", null]])(
    "%s → %s", (id, expected) => expect(formLeadStageFor(stages, id)).toBe(expected)
  );
  it("sin etapa calificada solo cuenta el cierre", () => {
    const simple = stages.filter((stage) => stage.kind !== "qualified");
    expect(formLeadStageFor(simple, "visita")).toBeNull();
    expect(formLeadStageFor(simple, "ganado")).toBe("cliente");
  });

  it("solo viaja el número de Meta, y nunca antes del envío", () => {
    const at = new Date("2026-12-28T00:00:00Z");
    const payload = buildFormLeadEvent({ eventName: "Cliente", occurredAt: at, submittedAt: at, metaLeadId: "12345678901234567" });
    expect(payload).toEqual({ data: [{
      event_name: "Cliente", event_time: at.getTime() / 1000 + 1, action_source: "system_generated",
      user_data: { lead_id: "12345678901234567" },
      custom_data: { event_source: "crm", lead_event_source: "Zorro Tech CRM" },
    }] });
  });

  it("un conjunto de datos sin acceso no da por perdidos los eventos", () => {
    const error = (subcode?: number) => new MetaApiError("x", { status: 400, code: 100, details: { error: { error_subcode: subcode } } });
    expect(isPermanent(error())).toBe(true);
    expect(isPermanent(error(33))).toBe(false);
    expect(isPermanent(new MetaApiError("x", { status: 503, code: 2 }))).toBe(false);
  });
});
