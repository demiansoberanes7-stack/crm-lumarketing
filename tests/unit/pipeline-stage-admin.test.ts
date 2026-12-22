import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getDb: vi.fn(),
  transaction: vi.fn(),
  relocateLeadsFromStage: vi.fn(),
  dispatchLeadMovedEffects: vi.fn(),
  update: vi.fn(),
  updateReturningQueue: [] as unknown[][],
  selectQueue: [] as unknown[][],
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
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));
vi.mock("@/server/pipeline-inmobiliario/service", () => ({
  PipelineInmobiliarioError: mocks.PipelineError,
}));
vi.mock("@/server/leads/stage-history", () => ({
  relocateLeadsFromStage: mocks.relocateLeadsFromStage,
  dispatchLeadMovedEffects: mocks.dispatchLeadMovedEffects,
  LeadRelocationError: class extends Error {},
}));

import { POST } from "@/app/api/pipeline/stages/route";
import { DELETE, PATCH } from "@/app/api/pipeline/stages/[id]/route";
import { POST as REORDER } from "@/app/api/pipeline/stages/reorder/route";

const owner = { userId: "owner_1", organizationId: "org_1", role: "owner" };
const advisor = { userId: "advisor_1", organizationId: "org_1", role: "advisor" };

function canonicalStage() {
  return {
    id: "stage_nuevo",
    organizationId: "org_1",
    name: "Nuevo",
    position: 0,
    kind: "open",
    pipelineKey: "inmobiliario",
    stageKey: "nuevo",
    createdAt: new Date(),
  };
}

function request(method: string, body?: unknown) {
  return new Request("http://local/api/pipeline/stages/stage_1", {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireSession.mockResolvedValue(owner);
  mocks.selectQueue = [];
  mocks.updateReturningQueue = [];
  const tx = {
    select: () => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.where = () => chain;
      chain.orderBy = () => chain;
      chain.limit = () => chain;
      chain.for = () => Promise.resolve(mocks.selectQueue.shift() ?? []);
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject?: (reason: unknown) => unknown
      ) => Promise.resolve(mocks.selectQueue.shift() ?? []).then(resolve, reject);
      return chain;
    },
    update: mocks.update.mockImplementation(() => ({
      set: () => ({
        where: () => ({
          returning: async () => mocks.updateReturningQueue.shift() ?? [],
        }),
      }),
    })),
    delete: vi.fn(() => ({ where: async () => [] })),
  };
  mocks.transaction.mockImplementation(async (run: (value: unknown) => unknown) => run(tx));
  mocks.getDb.mockReturnValue({ transaction: mocks.transaction });
});

describe("administración de etapas", () => {
  it("un asesor no puede crear etapas", async () => {
    mocks.requireSession.mockResolvedValue(advisor);
    const response = await POST(request("POST", { name: "Nueva" }));
    expect(response.status).toBe(403);
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("un asesor no puede editar ni eliminar etapas", async () => {
    mocks.requireSession.mockResolvedValue(advisor);
    const patched = await PATCH(request("PATCH", { name: "Otra" }), {
      params: Promise.resolve({ id: "stage_1" }),
    });
    const deleted = await DELETE(request("DELETE"), {
      params: Promise.resolve({ id: "stage_1" }),
    });
    expect(patched.status).toBe(403);
    expect(deleted.status).toBe(403);
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("no permite cambiar el tipo de una etapa canónica", async () => {
    mocks.selectQueue.push([canonicalStage()]);
    const response = await PATCH(request("PATCH", { kind: "qualified" }), {
      params: Promise.resolve({ id: "stage_nuevo" }),
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "canonical_stage_kind" },
    });
  });

  it("no permite eliminar las etapas canónicas del pipeline", async () => {
    mocks.selectQueue.push([canonicalStage()]);
    const response = await DELETE(request("DELETE"), {
      params: Promise.resolve({ id: "stage_nuevo" }),
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "canonical_stage" },
    });
  });

  it("rechaza reubicar tarjetas a una etapa de otro pipeline", async () => {
    mocks.selectQueue.push(
      [{ ...canonicalStage(), id: "stage_custom", stageKey: "custom_1" }],
      [{ n: 1 }],
      [{ ...canonicalStage(), id: "stage_general", pipelineKey: "general", stageKey: "" }]
    );
    const response = await DELETE(
      new Request("http://local/api/pipeline/stages/stage_custom?moveTo=stage_general", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "stage_custom" }) }
    );
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid_move_to" },
    });
    expect(mocks.relocateLeadsFromStage).not.toHaveBeenCalled();
  });

  it("un asesor no puede reordenar etapas", async () => {
    mocks.requireSession.mockResolvedValue(advisor);
    const response = await REORDER(request("POST", {
      pipelineKey: "inmobiliario",
      stageIds: ["stage_nuevo"],
    }));
    expect(response.status).toBe(403);
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("rechaza ids duplicados o un orden incompleto sin escribir", async () => {
    const duplicate = await REORDER(request("POST", {
      pipelineKey: "inmobiliario",
      stageIds: ["stage_nuevo", "stage_nuevo"],
    }));
    expect(duplicate.status).toBe(422);

    mocks.selectQueue.push([canonicalStage()]);
    const incomplete = await REORDER(request("POST", {
      pipelineKey: "inmobiliario",
      stageIds: ["stage_nuevo", "stage_ajena"],
    }));
    expect(incomplete.status).toBe(422);
    await expect(incomplete.json()).resolves.toMatchObject({
      error: { code: "incomplete_stage_order" },
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("reordena todas las etapas del pipeline en una transacción", async () => {
    const first = canonicalStage();
    const second = { ...canonicalStage(), id: "stage_contactado", stageKey: "contactado", position: 1 };
    mocks.selectQueue.push([first, second]);
    mocks.updateReturningQueue.push(
      [{ ...second, position: 0 }],
      [{ ...first, position: 1 }]
    );

    const response = await REORDER(request("POST", {
      pipelineKey: "inmobiliario",
      stageIds: [second.id, first.id],
    }));

    expect(response.status).toBe(200);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledTimes(2);
    await expect(response.json()).resolves.toMatchObject({
      stages: [{ id: second.id, position: 0 }, { id: first.id, position: 1 }],
    });
  });
});
