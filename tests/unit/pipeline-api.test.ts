import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/lib/crm/property-api", () => ({ apiRequest }));

import {
  createPipelineLead,
  loadPipelineLeadDetail,
  mapBoardLead,
  movePipelineLead,
} from "@/lib/crm/pipeline-api";

describe("pipeline inmobiliario API mapping", () => {
  beforeEach(() => apiRequest.mockReset());

  it("conserva importes en centavos, moneda, propiedad y asignación sin inventar notas", () => {
    const lead = mapBoardLead({
      id: "lead-1",
      contactId: "contact-1",
      stageId: "stage-1",
      stageKey: "nuevo",
      stageName: "Nuevo",
      position: 2,
      lastActivityAt: "2026-11-27T10:00:00.000Z",
      createdAt: "2026-11-26T10:00:00.000Z",
      amountCents: 12_345_678,
      currency: "USD",
      priority: "alta",
      channel: "whatsapp",
      propertyId: "prop-1",
      advisorUserId: "user-1",
      advisorName: "Asesor real",
      contact: { id: "contact-1", name: "Ana López", phone: "+526641234567", email: "ana@example.test" },
    });
    expect(lead).toMatchObject({
      amountCents: 12_345_678,
      potentialValueMXN: 123_456.78,
      currency: "USD",
      propertyId: "prop-1",
      advisorId: "user-1",
      advisorName: "Asesor real",
      stageKey: "nuevo",
      position: 2,
      notes: [],
      history: [],
    });
  });

  it("crea el contacto con teléfono normalizado, etapa real y medio válido", async () => {
    apiRequest.mockResolvedValue({ contact: { id: "contact-1" }, lead: { id: "lead-1" } });
    await createPipelineLead({
      name: "Ana López",
      phone: "+52 (664) 123-4567",
      email: null,
      propertyId: "prop-1",
      advisorUserId: "user-1",
      stageId: "stage-1",
      amountCents: 950_050,
      currency: "MXN",
      source: "Instagram",
    });
    expect(apiRequest).toHaveBeenCalledWith("/api/contacts", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining('"phone":"526641234567"'),
    }));
    const payload = JSON.parse(apiRequest.mock.calls[0]![1].body as string);
    expect(payload).toMatchObject({
      email: null,
      propertyId: "prop-1",
      advisorUserId: "user-1",
      stageId: "stage-1",
      pipelineKey: "inmobiliario",
      amountCents: 950_050,
      currency: "MXN",
      medium: "red_social",
      mediumDetail: "instagram",
    });
  });

  it("envía el código de pérdida del catálogo y conserva el motivo legible", async () => {
    apiRequest.mockResolvedValue({ ok: true });
    await movePipelineLead("lead-1", "perdido", "Compró con otra inmobiliaria");
    const [url, init] = apiRequest.mock.calls[0]!;
    expect(url).toBe("/api/leads/lead-1/perder");
    expect(JSON.parse(init.body as string)).toEqual({
      lossReason: "eligio_otro",
      lossNote: "Compró con otra inmobiliaria",
    });
  });

  it("usa el endpoint de avance para etapas no perdidas", async () => {
    apiRequest.mockResolvedValue({ ok: true });
    await movePipelineLead("lead-1", "contactado");
    expect(apiRequest.mock.calls[0]![0]).toBe("/api/leads/lead-1/avanzar");
    expect(JSON.parse(apiRequest.mock.calls[0]![1].body as string)).toEqual({ toStageKey: "contactado" });
  });

  it("mapea notas e historial reales del detalle", async () => {
    apiRequest.mockResolvedValue({
      lead: { id: "lead-1", contactId: "contact-1", stageId: "stage-1", amountCents: 100_000, currency: "MXN", createdAt: "2026-11-27T10:00:00.000Z" },
      stage: { id: "stage-1", name: "Contactado", stageKey: "contactado", kind: "open", pipelineKey: "inmobiliario", position: 1 },
      contact: { id: "contact-1", name: "Ana López", phone: "526641234567", channel: "whatsapp" },
      advisor: { id: "user-1", name: "Asesor real" },
      notes: [{ id: "note-1", body: "Nota persistida", createdAt: "2026-11-27T11:00:00.000Z", createdBy: "user-1" }],
      history: [{ id: "event-1", fromStageName: "Nuevo", toStageName: "Contactado", occurredAt: "2026-11-27T10:30:00.000Z" }],
    });
    const lead = await loadPipelineLeadDetail("lead-1", [{ id: "user-1", name: "Asesor real" }]);
    expect(lead.notes[0]).toMatchObject({ text: "Nota persistida", author: "Asesor real" });
    expect(lead.history[0]!.event).toBe("Nuevo → Contactado");
  });
});
