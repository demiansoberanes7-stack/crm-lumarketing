import { describe, expect, it, vi } from "vitest";
import {
  BUSINESS_EVENT_CATALOG,
  BusinessEventValidationError,
  createBusinessEvent,
  findBusinessEventDefinition,
  publishBusinessEvent,
  subscribeBusinessEvents,
  validateBusinessEvent,
} from "@/lib/events/business";

describe("catálogo tipado de eventos empresariales", () => {
  it("registra el catálogo versionado en versión 1", () => {
    expect(BUSINESS_EVENT_CATALOG.map((entry) => entry.type)).toEqual([
      "contact.created",
      "contact.updated",
      "message.received",
      "lead.created",
      "lead.stage.changed",
      "wordpress.lead.request.received",
    ]);
    expect(BUSINESS_EVENT_CATALOG.every((entry) => entry.version === 1)).toBe(true);
    expect(findBusinessEventDefinition("lead.created", 2)).toBeNull();
  });

  it("valida el evento de solicitud de WordPress y el consentimiento", () => {
    const event = createBusinessEvent({
      type: "wordpress.lead.request.received",
      organizationId: "org_1",
      source: "integration",
      eventId: "evt_wp_1",
      payload: {
        integrationId: "integration_1",
        contactId: "contact_1",
        leadId: "lead_1",
        propertyId: "property_1",
        source: "wordpress",
        privacyConsent: true,
        privacyConsentVersion: "wordpress-form-v1",
        attribution: { utm_source: "portal" },
      },
    });
    expect(event.type).toBe("wordpress.lead.request.received");
    expect(() => validateBusinessEvent({
      eventId: "evt_wp_bad",
      type: "wordpress.lead.request.received",
      version: 1,
      organizationId: "org_1",
      occurredAt: "2026-12-16T00:00:00.000Z",
      source: "integration",
      correlationId: null,
      payload: {
        integrationId: "integration_1",
        contactId: "contact_1",
        leadId: null,
        propertyId: "property_1",
        source: "wordpress",
        privacyConsent: false,
        privacyConsentVersion: "wordpress-form-v1",
        attribution: {},
      },
    })).toThrow(BusinessEventValidationError);
  });

  it("construye un sobre completo con payload validado", () => {
    const event = createBusinessEvent({
      type: "contact.created",
      organizationId: "org_1",
      source: "user",
      eventId: "evt_1",
      occurredAt: "2026-12-16T00:00:00.000Z",
      correlationId: "corr_1",
      payload: { contactId: "contact_1", name: "Ana" },
    });

    expect(event).toEqual({
      eventId: "evt_1",
      type: "contact.created",
      version: 1,
      organizationId: "org_1",
      occurredAt: "2026-12-16T00:00:00.000Z",
      source: "user",
      correlationId: "corr_1",
      payload: { contactId: "contact_1", name: "Ana" },
    });
  });

  it("rechaza payload inválido y tipos no registrados", () => {
    expect(() =>
      createBusinessEvent({
        type: "contact.created",
        organizationId: "org_1",
        source: "user",
        payload: { contactId: "", name: "Ana" },
      })
    ).toThrow(BusinessEventValidationError);

    expect(() =>
      validateBusinessEvent({
        eventId: "evt_2",
        type: "contact.deleted",
        version: 1,
        organizationId: "org_1",
        occurredAt: "2026-12-16T00:00:00.000Z",
        source: "system",
        correlationId: null,
        payload: {},
      })
    ).toThrow(BusinessEventValidationError);
  });
});

describe("publicación y consumo", () => {
  it("entrega solo eventos de la empresa y tipos solicitados", () => {
    const handler = vi.fn();
    const unsubscribe = subscribeBusinessEvents(
      { organizationId: "org_1", types: ["lead.stage.changed"] },
      handler
    );

    publishBusinessEvent({
      type: "lead.stage.changed",
      organizationId: "org_2",
      source: "agent",
      payload: {
        leadId: "lead_1",
        contactId: "contact_1",
        fromStageId: null,
        toStageId: "stage_1",
        source: "bot",
      },
    });
    publishBusinessEvent({
      type: "contact.created",
      organizationId: "org_1",
      source: "user",
      payload: { contactId: "contact_1", name: "Ana" },
    });
    const published = publishBusinessEvent({
      type: "lead.stage.changed",
      organizationId: "org_1",
      source: "user",
      payload: {
        leadId: "lead_1",
        contactId: "contact_1",
        fromStageId: "stage_0",
        toStageId: "stage_1",
        source: "dueno",
      },
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(published);
    unsubscribe();

    publishBusinessEvent({
      type: "lead.stage.changed",
      organizationId: "org_1",
      source: "user",
      payload: {
        leadId: "lead_2",
        contactId: "contact_2",
        fromStageId: null,
        toStageId: "stage_1",
        source: "dueno",
      },
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
