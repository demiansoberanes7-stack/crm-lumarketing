import { beforeEach, describe, expect, it } from "vitest";
import { createBusinessEvent } from "@/lib/events/business";
import {
  AUTOMATION_TRIGGER_REGISTRY,
  executableAutomationEvents,
  prepareAutomationTrigger,
  resetAutomationTriggerDedupe,
} from "@/server/automation-triggers";

describe("registro de disparadores del motor (Prompt 38)", () => {
  beforeEach(() => resetAutomationTriggerDedupe());

  it("registra los cuatro eventos exigidos contra el catálogo existente", () => {
    for (const type of [
      "contact.created",
      "message.received",
      "lead.created",
      "lead.stage.changed",
    ] as const) {
      expect(AUTOMATION_TRIGGER_REGISTRY[type].eventType).toBe(type);
    }
    expect(executableAutomationEvents()).toEqual([
      "contact.created",
      "message.received",
      "lead.created",
      "lead.stage.changed",
    ]);
  });

  it("prepara un disparo ejecutable y extrae el asunto del payload", () => {
    const event = createBusinessEvent({
      type: "message.received",
      organizationId: "org_1",
      source: "webhook",
      payload: {
        messageId: "msg_1",
        conversationId: "cv_1",
        channel: "whatsapp",
        text: "Hola, quiero información",
      },
    });
    const dispatch = prepareAutomationTrigger(event, "org_1");
    expect(dispatch).toMatchObject({
      registration: { status: "executable", handler: "runFlowsForMessage" },
      subject: "Hola, quiero información",
      duplicate: false,
    });
  });

  it("rechaza el evento de otro tenant", () => {
    const event = createBusinessEvent({
      type: "lead.stage.changed",
      organizationId: "org_2",
      source: "user",
      payload: {
        leadId: "ld_1",
        contactId: "ct_1",
        fromStageId: null,
        toStageId: "stg_1",
        source: "dueno",
      },
    });
    expect(prepareAutomationTrigger(event, "org_1")).toBeNull();
  });

  it("marca duplicados por tenant y eventId", () => {
    const event = createBusinessEvent({
      type: "message.received",
      organizationId: "org_1",
      source: "webhook",
      payload: {
        messageId: "msg_dup",
        conversationId: "cv_1",
        channel: "whatsapp",
      },
    });
    expect(prepareAutomationTrigger(event, "org_1")?.duplicate).toBe(false);
    expect(prepareAutomationTrigger(event, "org_1")?.duplicate).toBe(true);
    const sameIdOtherTenant = { ...event, organizationId: "org_2", eventId: event.eventId };
    expect(prepareAutomationTrigger(sameIdOtherTenant, "org_2")?.duplicate).toBe(false);
  });

  it("conecta las altas a sus triggers visuales y deja fuera eventos no soportados", () => {
    expect(AUTOMATION_TRIGGER_REGISTRY["contact.created"]).toMatchObject({
      status: "executable",
      handler: "runFlowsForContactCreated",
    });
    expect(AUTOMATION_TRIGGER_REGISTRY["lead.created"]).toMatchObject({
      status: "executable",
      handler: "runFlowsForNewLead",
    });
    expect(AUTOMATION_TRIGGER_REGISTRY["contact.updated"].status).toBe("pending");
    expect(AUTOMATION_TRIGGER_REGISTRY["wordpress.lead.request.received"].status).toBe("pending");
  });
});
