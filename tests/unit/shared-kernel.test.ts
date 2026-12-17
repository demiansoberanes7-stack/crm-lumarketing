import { describe, expect, it } from "vitest";
import {
  DomainError,
  defineDomainEvent,
  domainFailure,
  isDomainEvent,
  isDomainFailure,
  toLegacyFailure,
} from "@/modules/shared";
import {
  contactRecordContract,
  createContactContract,
} from "@/modules/contacts/contracts/contact";

describe("shared kernel", () => {
  it("los errores de dominio conservan código y mensaje", () => {
    const error = domainFailure("duplicate", "Ya existe");
    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe("duplicate");
    expect(toLegacyFailure(error)).toEqual({
      ok: false,
      code: "duplicate",
      message: "Ya existe",
    });
    expect(isDomainFailure(toLegacyFailure(error))).toBe(true);
    expect(isDomainFailure({ ok: true })).toBe(false);
  });

  it("los eventos de dominio son datos puros identificables", () => {
    const event = defineDomainEvent({
      eventId: "evt_1",
      type: "contact.created",
      occurredAt: "2026-12-16T00:00:00.000Z",
      organizationId: "org_1",
      payload: { id: "contact_1" },
    });
    expect(isDomainEvent(event)).toBe(true);
    expect(isDomainEvent({ type: "contact.created" })).toBe(false);
  });
});

describe("contratos del dominio contacts", () => {
  it("acepta el alta canónica y rechaza una fuente inventada", () => {
    expect(createContactContract.safeParse({ name: "Ana", phone: "525512345678" }).success).toBe(true);
    expect(createContactContract.safeParse({ source: "landing" }).success).toBe(false);
  });

  it("expone los campos del formulario de la landing en el contrato de ficha", () => {
    for (const key of ["email", "creditType", "budget", "zoneOfInterest"]) {
      expect(key in contactRecordContract.shape).toBe(true);
    }
  });
});
