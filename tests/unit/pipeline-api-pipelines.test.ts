import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  recordDiagnostic: vi.fn(),
  listVisiblePipelines: vi.fn(),
  getVisiblePipeline: vi.fn(),
  createUserPipeline: vi.fn(),
  archiveUserPipeline: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/server/pipelines", () => ({
  listVisiblePipelines: mocks.listVisiblePipelines,
  getVisiblePipeline: mocks.getVisiblePipeline,
  createUserPipeline: mocks.createUserPipeline,
  archiveUserPipeline: mocks.archiveUserPipeline,
}));

import { DELETE, GET, POST } from "@/app/api/pipelines/route";

const definition = {
  id: "pipeline_1",
  key: "pipeline1",
  name: "Inmobiliaria",
  ownerUserId: "user_1",
  isSystem: false,
};

function post(body: unknown) {
  return POST(
    new Request("http://local/api/pipelines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role: "admin",
  });
  mocks.listVisiblePipelines.mockResolvedValue([definition]);
  mocks.createUserPipeline.mockResolvedValue(definition);
});

describe("GET /api/pipelines", () => {
  it("devuelve los pipelines visibles para la sesión", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ pipelines: [definition] });
    expect(mocks.listVisiblePipelines).toHaveBeenCalledWith("org_1", "user_1", "admin");
  });
});

describe("POST /api/pipelines", () => {
  it("un administrador crea un pipeline; sin stages nacen las seis sugeridas", async () => {
    const response = await post({ name: "  Inmobiliaria  " });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ pipeline: definition });
    expect(mocks.createUserPipeline).toHaveBeenCalledWith({
      organizationId: "org_1",
      userId: "user_1",
      name: "Inmobiliaria",
      stages: undefined,
    });
  });

  it("rechaza la creación para miembros no administradores", async () => {
    mocks.requireSession.mockResolvedValue({ userId: "user_1", organizationId: "org_1", role: "advisor" });

    const response = await post({ name: "No permitido" });

    expect(response.status).toBe(403);
    expect(mocks.createUserPipeline).not.toHaveBeenCalled();
  });

  it("archiva un pipeline personal", async () => {
    mocks.archiveUserPipeline.mockResolvedValue(definition);

    const response = await DELETE(new Request("http://local/api/pipelines?pipeline=pipeline1", { method: "DELETE" }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ pipeline: definition });
    expect(mocks.archiveUserPipeline).toHaveBeenCalledWith({ organizationId: "org_1", key: "pipeline1" });
  });

  it("acepta hasta veinte etapas con kinds válidos", async () => {
    const stages = [
      { name: "Nuevo", kind: "open" },
      { name: "Calificado", kind: "qualified" },
      { name: "Ganado", kind: "won" },
      { name: "Perdido", kind: "lost" },
      { name: "Visita", kind: "open" },
      { name: "Cierre", kind: "qualified" },
    ];

    const response = await post({ name: "Mi pipeline", stages });

    expect(response.status).toBe(201);
    expect(mocks.createUserPipeline).toHaveBeenCalledWith({
      organizationId: "org_1",
      userId: "user_1",
      name: "Mi pipeline",
      stages,
    });
  });

  it("rechaza nombre fuera de 1..120 y más de veinte etapas", async () => {
    expect((await post({ name: "" })).status).toBe(422);
    expect((await post({ name: "x".repeat(121) })).status).toBe(422);
    expect(
      (
        await post({
          name: "Válido",
          stages: Array.from({ length: 21 }, () => ({ name: "Etapa", kind: "open" })),
        })
      ).status
    ).toBe(422);
    expect(mocks.createUserPipeline).not.toHaveBeenCalled();
  });

  it("rechaza un kind desconocido", async () => {
    const response = await post({
      name: "Válido",
      stages: [{ name: "Etapa", kind: "desconocido" }],
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_body" } });
    expect(mocks.createUserPipeline).not.toHaveBeenCalled();
  });
});
