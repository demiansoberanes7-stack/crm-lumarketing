import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getDb: vi.fn(),
  transaction: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  getContactById: vi.fn(),
  canAccessContact: vi.fn(),
  isAdminRole: vi.fn(),
  resolveAssignmentTarget: vi.fn(),
  validatePipelineCreation: vi.fn(),
  createLeadForContact: vi.fn(),
  dispatchLeadCreatedEffects: vi.fn(),
  archiveLeadFromPipeline: vi.fn(),
  PipelineError: class extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/lib/db", () => ({
  getDb: mocks.getDb,
  schema: {
    contact: {
      organizationId: "contact.organizationId",
      id: "contact.id",
      email: "contact.email",
      updatedAt: "contact.updatedAt",
    },
  },
}));
vi.mock("@/lib/db/tenant", () => ({ scoped: vi.fn(() => "tenant-scope") }));
vi.mock("@/server/contacts", () => ({ getContactById: mocks.getContactById }));
vi.mock("@/server/pipeline-inmobiliario/access", () => ({
  canAccessContact: mocks.canAccessContact,
  isAdminRole: mocks.isAdminRole,
  resolveAssignmentTarget: mocks.resolveAssignmentTarget,
}));
vi.mock("@/server/pipeline-inmobiliario/service", () => ({
  PipelineInmobiliarioError: mocks.PipelineError,
  validatePipelineCreation: mocks.validatePipelineCreation,
}));
vi.mock("@/server/inbox/lead-activity", () => ({
  createLeadForContact: mocks.createLeadForContact,
  dispatchLeadCreatedEffects: mocks.dispatchLeadCreatedEffects,
  LeadCreationError: class extends Error {
    constructor(public code: string, message: string) {
      super(message);
    }
  },
}));
vi.mock("@/server/leads/service", () => ({
  archiveLeadFromPipeline: mocks.archiveLeadFromPipeline,
}));

import { POST } from "@/app/api/pipeline/leads/route";
import { DELETE } from "@/app/api/pipeline/leads/[id]/route";

function request(body: unknown) {
  return POST(
    new Request("http://local/api/pipeline/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role: "owner",
  });
  mocks.isAdminRole.mockReturnValue(true);
  mocks.getContactById.mockResolvedValue({ id: "contact_1" });
  mocks.validatePipelineCreation.mockResolvedValue({
    stageId: "stage_1",
    pipelineKey: "inmobiliario",
    propertyId: null,
  });
  mocks.resolveAssignmentTarget.mockResolvedValue({ ok: true, userId: "user_1" });
  mocks.createLeadForContact.mockResolvedValue({ id: "lead_1", stageId: "stage_1" });
  mocks.dispatchLeadCreatedEffects.mockResolvedValue(undefined);
  mocks.archiveLeadFromPipeline.mockResolvedValue({ ok: true });
  mocks.where.mockResolvedValue([]);
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.update.mockReturnValue({ set: mocks.set });
  const tx = { update: mocks.update };
  mocks.transaction.mockImplementation(async (run: (value: unknown) => unknown) => run(tx));
  mocks.getDb.mockReturnValue({ transaction: mocks.transaction });
});

describe("DELETE /api/pipeline/leads/[id]", () => {
  it("archiva sólo la oportunidad y conserva al cliente", async () => {
    const response = await DELETE(
      new Request("http://local/api/pipeline/leads/lead_1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "lead_1" }) }
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ archived: true });
    expect(mocks.archiveLeadFromPipeline).toHaveBeenCalledWith({
      session: { userId: "user_1", organizationId: "org_1", role: "owner" },
      leadId: "lead_1",
    });
  });

  it("no revela oportunidades de otro tenant", async () => {
    mocks.archiveLeadFromPipeline.mockResolvedValue({ ok: false, code: "not_found" });

    const response = await DELETE(
      new Request("http://local/api/pipeline/leads/lead_ajeno", { method: "DELETE" }),
      { params: Promise.resolve({ id: "lead_ajeno" }) }
    );

    expect(response.status).toBe(404);
  });

  it("responde 403 cuando el asesor no es dueño de la oportunidad", async () => {
    mocks.archiveLeadFromPipeline.mockResolvedValue({ ok: false, code: "forbidden" });

    const response = await DELETE(
      new Request("http://local/api/pipeline/leads/lead_1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "lead_1" }) }
    );

    expect(response.status).toBe(403);
  });
});

describe("POST /api/pipeline/leads", () => {
  it("requiere un contacto de la organización antes de crear el lead", async () => {
    mocks.getContactById.mockResolvedValue(null);

    const response = await request({ contactId: "contact_ajeno", stageId: "stage_1" });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid_contact" },
    });
    expect(mocks.createLeadForContact).not.toHaveBeenCalled();
  });

  it("rechaza etapas inexistentes o de cierre dentro del tenant", async () => {
    mocks.validatePipelineCreation.mockRejectedValue(
      new mocks.PipelineError(422, "invalid_stage", "Etapa inválida")
    );

    const response = await request({ contactId: "contact_1", stageId: "stage_lost" });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid_stage" },
    });
    expect(mocks.createLeadForContact).not.toHaveBeenCalled();
  });

  it("crea el lead con monto y moneda en la misma transacción", async () => {
    const response = await request({
      contactId: "contact_1",
      stageId: "stage_1",
      amountCents: 125000,
      currency: "USD",
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      lead: { id: "lead_1", stageId: "stage_1" },
    });
    expect(mocks.createLeadForContact).toHaveBeenCalledWith({
      organizationId: "org_1",
      contactId: "contact_1",
      stageId: "stage_1",
      pipelineKey: "inmobiliario",
      propertyId: null,
      assignedUserId: "user_1",
      assignedByUserId: "user_1",
      amountCents: 125000,
      currency: "USD",
      source: "dueno",
      actorUserId: "user_1",
      executor: expect.any(Object),
      deferSideEffects: true,
    });
    expect(mocks.dispatchLeadCreatedEffects).toHaveBeenCalled();
    expect(mocks.transaction.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.dispatchLeadCreatedEffects.mock.invocationCallOrder[0]!
    );
  });

  it("actualiza el email y crea el lead en la misma transacción", async () => {
    const response = await request({
      contactId: "contact_1",
      stageId: "stage_1",
      email: "cliente@example.com",
    });

    expect(response.status).toBe(201);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ id: "contact.id" }));
    expect(mocks.set).toHaveBeenCalledWith({
      email: "cliente@example.com",
      updatedAt: expect.any(Date),
    });
  });

  it("rechaza monedas fuera de MXN/USD", async () => {
    const response = await request({
      contactId: "contact_1",
      stageId: "stage_1",
      amountCents: 1000,
      currency: "EUR",
    });

    expect(response.status).toBe(422);
    expect(mocks.createLeadForContact).not.toHaveBeenCalled();
  });
});
