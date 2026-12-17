import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  findProperty: vi.fn(),
  createLead: vi.fn(),
  getDb: vi.fn(),
  selectCount: 0,
}));

vi.mock("@/server/lumark-connect/authorize", () => ({
  authorizeLumarkConnect: mocks.authorize,
}));
vi.mock("@/server/connect/inventory", () => ({
  findPublishableProduct: mocks.findProperty,
}));
vi.mock("@/server/lumark-connect/service", () => ({
  createLumarkConnectContact: mocks.createLead,
  lumarkLeadRequestEventId: () => "evt_wp_test",
}));
vi.mock("@/lib/events/business", () => ({ ensureBusinessEventOutboxSchema: vi.fn() }));
vi.mock("@/lib/db/tenant", () => ({ scoped: (...values: unknown[]) => values.at(-1) }));
vi.mock("@/lib/db", () => ({
  schema: {
    connectIntegration: { organizationId: "organizationId", id: "integrationId" },
    businessEventOutbox: { eventId: "eventId" },
  },
  getDb: mocks.getDb,
}));

import { POST } from "@/app/api/lumark-connect/v1/contacts/route";

const context = {
  organizationId: "org_1",
  integrationId: "integration_1",
  permissions: new Set(["lead.create", "property.read"]),
};
const integration = { id: "integration_1", organizationId: "org_1", status: "activa" };

function request(body: Record<string, unknown>) {
  return new Request("https://crm.example.test/api/lumark-connect/v1/contacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    name: "Ada Lovelace",
    phone: "+52 (55) 1234-5678",
    email: "ada@example.test",
    message: "Me interesa la propiedad.",
    propertyId: "property_1",
    privacyConsent: true,
    idempotencyKey: "12345678-1234-4234-8234-123456789012",
    formStartedAt: Date.now() - 4000,
    attribution: { utm_source: "portal", ignored: "not forwarded" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.selectCount = 0;
  mocks.authorize.mockResolvedValue(context);
  mocks.findProperty.mockResolvedValue({ id: "property_1", name: "Casa CRM" });
  mocks.createLead.mockResolvedValue({ contactId: "contact_1", leadId: "lead_1", duplicateContact: false });
  mocks.getDb.mockReturnValue({
    select: () => {
      mocks.selectCount++;
      const call = mocks.selectCount;
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.where = () => chain;
      chain.limit = async () => call === 1 ? [] : [integration];
      return chain;
    },
  });
});

describe("captación pública WordPress → CRM", () => {
  it("vuelve a validar ficha y autorización antes de delegar la solicitud", async () => {
    const response = await POST(request(validBody()));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(mocks.authorize).toHaveBeenCalledWith(expect.any(Request), "lead.create");
    expect(mocks.findProperty).toHaveBeenCalledWith(context, integration, "property_1");
    expect(mocks.createLead).toHaveBeenCalledWith(context, expect.objectContaining({
      name: "Ada Lovelace",
      propertyId: "property_1",
      privacyConsent: true,
      attribution: { utm_source: "portal", ignored: "not forwarded" },
      idempotencyKey: "12345678-1234-4234-8234-123456789012",
    }), integration, { id: "property_1", name: "Casa CRM" });
  });

  it("rechaza solicitudes sin consentimiento o sin un medio de contacto", async () => {
    const noConsent = await POST(request(validBody({ privacyConsent: false })));
    const noContact = await POST( request(validBody({ phone: null, email: null })));

    expect(noConsent.status).toBe(422);
    expect(noContact.status).toBe(422);
    expect(mocks.createLead).not.toHaveBeenCalled();
  });

  it("no crea prospectos para una ficha que ya no está publicada para esa integración", async () => {
    mocks.findProperty.mockResolvedValue(null);
    const response = await POST(request(validBody()));

    expect(response.status).toBe(404);
    expect(mocks.createLead).not.toHaveBeenCalled();
  });
});
