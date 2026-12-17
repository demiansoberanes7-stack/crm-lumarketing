import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchIdentities: vi.fn(),
  updateFields: vi.fn(),
  insertContact: vi.fn(),
  firstStage: vi.fn(),
  createLead: vi.fn(),
  inserts: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    insert: () => ({ values: async (values: Record<string, unknown>) => { mocks.inserts.push(values); } }),
  }),
  schema: {
    connectIntegration: {},
    catalogProduct: {},
    contactNote: {},
    businessEventOutbox: {},
  },
}));
vi.mock("@/modules/contacts/infrastructure/contact-write-repository", () => ({
  contactRepository: {
    searchIdentities: mocks.searchIdentities,
    updateFields: mocks.updateFields,
    insert: mocks.insertContact,
    findByWaIdentity: vi.fn(),
  },
}));
vi.mock("@/modules/contacts/infrastructure/contact-effects", () => ({
  contactEffects: { firstStage: mocks.firstStage, createLead: mocks.createLead },
}));
vi.mock("@/lib/events/business", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/events/business")>(),
  ensureBusinessEventOutboxSchema: vi.fn(),
}));

import { createLumarkConnectContact } from "@/server/lumark-connect/service";

describe("service de solicitud WordPress → identidad CRM → oportunidad", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.inserts.length = 0;
    mocks.searchIdentities.mockResolvedValue({
      organizationId: "org_1",
      query: {},
      total: 1,
      matches: [{
        contactId: "contact_existing",
        name: "Ada",
        channel: "whatsapp",
        normalizedIdentity: "525512345678",
        email: "ada@example.test",
        score: 70,
        reasons: ["correo electrónico idéntico"],
      }],
    });
    mocks.updateFields.mockResolvedValue(undefined);
    mocks.firstStage.mockResolvedValue({ id: "stage_open" });
    mocks.createLead.mockResolvedValue({ id: "lead_1", stageId: "stage_open" });
  });

  it("actualiza la identidad unificada, registra mensaje/atribución y crea el evento versionado", async () => {
    const result = await createLumarkConnectContact(
      { organizationId: "org_1", integrationId: "integration_1" } as never,
      {
        name: "Ada Lovelace",
        phone: "+52 (55) 1234-5678",
        email: "ADA@example.test",
        message: "Quiero conocer la propiedad.",
        propertyId: "property_1",
        privacyConsent: true,
        idempotencyKey: "12345678-1234-4234-8234-123456789012",
        attribution: { utm_source: "portal", ignored: "drop" },
      },
      { id: "integration_1", organizationId: "org_1" } as never,
      { id: "property_1", name: "Casa CRM" }
    );

    expect(result).toEqual({ contactId: "contact_existing", leadId: "lead_1", duplicateContact: true });
    expect(mocks.updateFields).toHaveBeenCalledWith("org_1", "contact_existing", expect.objectContaining({
      name: "Ada Lovelace",
      phone: "525512345678",
      email: "ada@example.test",
    }), expect.objectContaining({ now: expect.any(Date) }));
    expect(mocks.firstStage).toHaveBeenCalledWith("org_1", "prospectos");
    expect(mocks.createLead).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org_1", contactId: "contact_existing", stageId: "stage_open", source: "sistema", actorUserId: null,
    }));
    expect(mocks.inserts[0]?.body).toContain("Quiero conocer la propiedad.");
    expect(mocks.inserts[0]?.body).toContain('"utm_source":"portal"');
    expect(mocks.inserts[0]?.source).toBe("wordpress");
    expect(mocks.inserts[1]).toMatchObject({
      type: "wordpress.lead.request.received",
      version: 1,
      source: "integration",
      aggregateType: "lead-request",
      aggregateId: "lead_1",
      payload: {
        integrationId: "integration_1",
        contactId: "contact_existing",
        leadId: "lead_1",
        propertyId: "property_1",
        privacyConsent: true,
        privacyConsentVersion: "wordpress-form-v1",
        attribution: { utm_source: "portal" },
      },
    });
  });
});
