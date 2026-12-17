import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  recordDiagnostic: vi.fn(),
  getDb: vi.fn(),
  eq: vi.fn(),
  scoped: vi.fn(),
  getContactById: vi.fn(),
  createLeadForContact: vi.fn(),
  updateLead: vi.fn(),
  archiveLeadFromPipeline: vi.fn(),
  getVisiblePipeline: vi.fn(),
  firstPipelineStage: vi.fn(),
  limit: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("drizzle-orm", () => ({ eq: mocks.eq }));
vi.mock("@/lib/db", () => ({
  getDb: mocks.getDb,
  schema: {
    pipelineStage: { id: "stage.id", kind: "stage.kind", pipeline: "stage.pipeline", organizationId: "stage.organizationId" },
  },
}));
vi.mock("@/lib/db/tenant", () => ({ scoped: mocks.scoped }));
vi.mock("@/modules/contacts/public", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/contacts/public")>()),
  getContactById: mocks.getContactById,
}));
vi.mock("@/server/inbox/lead-activity", () => ({ createLeadForContact: mocks.createLeadForContact }));
vi.mock("@/server/leads/service", () => ({
  updateLead: mocks.updateLead,
  archiveLeadFromPipeline: mocks.archiveLeadFromPipeline,
}));
vi.mock("@/server/pipelines", () => ({ getVisiblePipeline: mocks.getVisiblePipeline }));
vi.mock("@/server/leads/pipeline", () => ({ firstPipelineStage: mocks.firstPipelineStage }));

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
  mocks.requireSession.mockResolvedValue({ userId: "user_1", organizationId: "org_1", role: "owner" });
  mocks.eq.mockReturnValue("stage-id-eq");
  mocks.scoped.mockReturnValue("tenant-scoped-condition");
  mocks.getContactById.mockResolvedValue({ id: "contact_1" });
  mocks.getVisiblePipeline.mockResolvedValue({
    id: "pipeline_1",
    key: "prospectos",
    name: "Prospectos",
    ownerUserId: null,
    isSystem: true,
  });
  mocks.firstPipelineStage.mockResolvedValue({ id: "stage_1", kind: "open" });
  mocks.limit.mockResolvedValue([{ id: "stage_1", kind: "open", pipeline: "prospectos" }]);
  const query = {
    from: vi.fn(),
    where: vi.fn(),
    limit: mocks.limit,
  };
  query.from.mockReturnValue(query);
  query.where.mockReturnValue(query);
  mocks.getDb.mockReturnValue({ select: vi.fn().mockReturnValue(query) });
  mocks.createLeadForContact.mockResolvedValue({ id: "lead_1", stageId: "stage_1" });
  mocks.updateLead.mockResolvedValue({ ok: true, lead: { id: "lead_1", stageId: "stage_1", amountCents: 125000 } });
  mocks.archiveLeadFromPipeline.mockResolvedValue({ ok: true });
});

describe("DELETE /api/pipeline/leads/[id]", () => {
  it("archiva la oportunidad en la organización de la sesión y conserva al cliente", async () => {
    const response = await DELETE(
      new Request("http://local/api/pipeline/leads/lead_1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "lead_1" }) }
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ archived: true });
    expect(mocks.archiveLeadFromPipeline).toHaveBeenCalledWith({
      organizationId: "org_1",
      leadId: "lead_1",
    });
  });

  it("no revela ni archiva oportunidades de otro tenant", async () => {
    mocks.archiveLeadFromPipeline.mockResolvedValue({ ok: false });

    const response = await DELETE(
      new Request("http://local/api/pipeline/leads/lead_ajeno", { method: "DELETE" }),
      { params: Promise.resolve({ id: "lead_ajeno" }) }
    );

    expect(response.status).toBe(404);
  });
});

describe("POST /api/pipeline/leads", () => {
  it("requiere un contacto de la organización antes de crear el lead", async () => {
    mocks.getContactById.mockResolvedValue(null);

    const response = await request({ contactId: "contact_ajeno", stageId: "stage_1" });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_contact" } });
    expect(mocks.createLeadForContact).not.toHaveBeenCalled();
  });

  it("rechaza etapas inexistentes o de cierre dentro del tenant", async () => {
    mocks.limit.mockResolvedValue([{ id: "stage_1", kind: "lost" }]);

    const response = await request({ contactId: "contact_1", stageId: "stage_1" });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_stage" } });
    expect(mocks.scoped).toHaveBeenCalledWith(
      "stage.organizationId",
      "org_1",
      "stage-id-eq"
    );
    expect(mocks.createLeadForContact).not.toHaveBeenCalled();
  });

  it("crea en la etapa elegida y guarda el monto opcional en centavos", async () => {
    const response = await request({ contactId: "contact_1", stageId: "stage_1", amountCents: 125000 });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      lead: { id: "lead_1", stageId: "stage_1", amountCents: 125000 },
    });
    expect(mocks.createLeadForContact).toHaveBeenCalledWith({
      organizationId: "org_1",
      contactId: "contact_1",
      stageId: "stage_1",
      source: "dueno",
      actorUserId: "user_1",
      preventDuplicate: true,
    });
    expect(mocks.updateLead).toHaveBeenCalledWith({
      organizationId: "org_1",
      actorUserId: "user_1",
      leadId: "lead_1",
      amountCents: 125000,
    });
  });

  it("no intenta guardar un monto si se omite", async () => {
    const response = await request({ contactId: "contact_1", stageId: "stage_1" });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ lead: { id: "lead_1", stageId: "stage_1" } });
    expect(mocks.updateLead).not.toHaveBeenCalled();
  });

  it("rechaza la etapa de otro pipeline aunque exista en el tenant", async () => {
    mocks.limit.mockResolvedValue([{ id: "stage_1", kind: "open", pipeline: "clientes" }]);

    const response = await request({ contactId: "contact_1", stageId: "stage_1" });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_stage" } });
    expect(mocks.createLeadForContact).not.toHaveBeenCalled();
  });

  it("devuelve 404 si el pipeline solicitado no es visible", async () => {
    mocks.getVisiblePipeline.mockResolvedValue(null);

    const response = await POST(
      new Request("http://local/api/pipeline/leads?pipeline=privado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactId: "contact_1", stageId: "stage_1" }),
      })
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "pipeline_not_found" } });
    expect(mocks.getContactById).not.toHaveBeenCalled();
    expect(mocks.createLeadForContact).not.toHaveBeenCalled();
  });

  it("devuelve conflicto si el contacto ya pertenece a otro pipeline personalizado", async () => {
    mocks.getVisiblePipeline.mockResolvedValue({
      id: "pipeline_custom",
      key: "custom_1",
      name: "Efrain Torres",
      ownerUserId: "user_1",
      isSystem: false,
    });
    mocks.limit.mockResolvedValue([{ id: "stage_custom", kind: "open", pipeline: "custom_1" }]);
    mocks.createLeadForContact.mockResolvedValue({ blocked: true, reason: "custom_pipeline_conflict" });

    const response = await POST(
      new Request("http://local/api/pipeline/leads?pipeline=custom_1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactId: "contact_1", stageId: "stage_custom" }),
      })
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "contact_pipeline_conflict" } });
    expect(mocks.createLeadForContact).toHaveBeenCalledWith(expect.objectContaining({ pipelineKey: "custom_1" }));
  });

  it("infiere el pipeline desde la etapa para clientes sin query param", async () => {
    mocks.getVisiblePipeline.mockImplementation(async (_org, _user, _role, key) =>
      key === "custom_1"
        ? { id: "pipeline_custom", key: "custom_1", name: "Efrain Torres", ownerUserId: "user_1", isSystem: false }
        : null
    );
    mocks.limit.mockResolvedValue([{ id: "stage_custom", kind: "open", pipeline: "custom_1" }]);

    const response = await request({ contactId: "contact_1", stageId: "stage_custom" });

    expect(response.status).toBe(201);
    expect(mocks.createLeadForContact).toHaveBeenCalledWith(expect.objectContaining({ pipelineKey: "custom_1" }));
  });
});
