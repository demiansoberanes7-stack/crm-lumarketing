import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  canManageTeam: vi.fn(),
  scoped: vi.fn(),
  eq: vi.fn(),
  or: vi.fn(),
  isNull: vi.fn(),
  newId: vi.fn(),
  ensurePipelineSchema: vi.fn(),
}));

vi.mock("drizzle-orm", () => ({
  eq: mocks.eq,
  or: mocks.or,
  isNull: mocks.isNull,
}));
vi.mock("@/lib/auth/team-roles", () => ({ canManageTeam: mocks.canManageTeam }));
vi.mock("@/lib/db/ids", () => ({ newId: mocks.newId }));
vi.mock("@/lib/db/tenant", () => ({ scoped: mocks.scoped }));
vi.mock("@/server/leads/pipeline-schema", () => ({
  ensurePipelineSchema: mocks.ensurePipelineSchema,
}));
vi.mock("@/lib/db", () => ({
  getDb: mocks.getDb,
  schema: {
    pipeline: {
      id: "pipeline.id",
      organizationId: "pipeline.organizationId",
      key: "pipeline.key",
      name: "pipeline.name",
      ownerUserId: "pipeline.ownerUserId",
      isSystem: "pipeline.isSystem",
      archivedAt: "pipeline.archivedAt",
    },
    pipelineStage: { id: "stage.id" },
  },
}));

import { schema } from "@/lib/db";
import {
  createUserPipeline,
  getVisiblePipeline,
  listVisiblePipelines,
} from "@/server/pipelines";

const rows = [
  {
    id: "p_sys",
    key: "prospectos",
    name: "Prospectos",
    ownerUserId: null,
    isSystem: true,
  },
  {
    id: "p_mine",
    key: "mine",
    name: "Mío",
    ownerUserId: "user_1",
    isSystem: false,
  },
  {
    id: "p_other",
    key: "ajeno",
    name: "Ajeno",
    ownerUserId: "user_2",
    isSystem: false,
  },
];

const state = { stageValues: [] as Record<string, unknown>[] };

function fakeDb() {
  const insertChain = {
    values: (values: unknown) => {
      if (Array.isArray(values)) state.stageValues.push(...(values as Record<string, unknown>[]));
      return { onConflictDoNothing: () => Promise.resolve([]) };
    },
  };
  return {
    insert: () => insertChain,
    select: () => ({
      from: () => ({
        where: (condition: { conditions: unknown[] }) =>
          Promise.resolve(
            condition.conditions.includes("visibility-or")
              ? rows.filter((row) => row.isSystem || row.ownerUserId === "user_1")
              : rows
          ),
      }),
    }),
    transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        insert: () => ({
          values: (values: unknown) => {
            if (Array.isArray(values)) {
              state.stageValues.push(...(values as Record<string, unknown>[]));
            }
            return Promise.resolve([]);
          },
        }),
      }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.stageValues = [];
  mocks.getDb.mockReturnValue(fakeDb());
  mocks.scoped.mockImplementation((column: unknown, organizationId: unknown, ...conditions: unknown[]) => ({
    column,
    organizationId,
    conditions,
  }));
  mocks.isNull.mockReturnValue("archived-null");
  mocks.eq.mockImplementation((column: unknown, value: unknown) => `eq:${String(column)}:${String(value)}`);
  mocks.or.mockReturnValue("visibility-or");
  mocks.canManageTeam.mockReturnValue(true);
  let n = 0;
  mocks.newId.mockImplementation((prefix: string) => `${prefix}_${++n}`);
});

describe("listVisiblePipelines", () => {
  it("admin ve todos los pipelines de la organización", async () => {
    mocks.canManageTeam.mockReturnValue(true);

    const pipelines = await listVisiblePipelines("org_1", "user_1", "owner");

    expect(pipelines.map((p) => p.key)).toEqual(["prospectos", "ajeno", "mine"]);
    expect(mocks.canManageTeam).toHaveBeenCalledWith("owner");
    expect(mocks.or).not.toHaveBeenCalled();
    expect(mocks.scoped).toHaveBeenCalledWith(
      schema.pipeline.organizationId,
      "org_1",
      "archived-null",
      undefined
    );
  });

  it("advisor ve los del sistema y solo los que él creó", async () => {
    mocks.canManageTeam.mockReturnValue(false);

    const pipelines = await listVisiblePipelines("org_1", "user_1", "advisor");

    expect(pipelines.map((p) => p.key)).toEqual(["prospectos", "mine"]);
    expect(mocks.or).toHaveBeenCalledWith(
      "eq:pipeline.isSystem:true",
      "eq:pipeline.ownerUserId:user_1"
    );
    expect(mocks.scoped).toHaveBeenCalledWith(
      schema.pipeline.organizationId,
      "org_1",
      "archived-null",
      "visibility-or"
    );
  });

  it("getVisiblePipeline devuelve null para una clave invisible", async () => {
    mocks.canManageTeam.mockReturnValue(false);

    await expect(getVisiblePipeline("org_1", "user_1", "advisor", "ajeno")).resolves.toBeNull();
    await expect(getVisiblePipeline("org_1", "user_1", "advisor", "mine")).resolves.toMatchObject({
      key: "mine",
    });
  });
});

describe("createUserPipeline", () => {
  it("crea el pipeline con seis etapas sugeridas cuando no se envían stages", async () => {
    const created = await createUserPipeline({
      organizationId: "org_1",
      userId: "user_1",
      name: "  Inmobiliaria  ",
    });

    expect(created).toMatchObject({ name: "Inmobiliaria", ownerUserId: "user_1", isSystem: false });
    expect(state.stageValues).toHaveLength(6);
    expect(state.stageValues.map((s) => s.name)).toEqual([
      "Nuevo contacto",
      "Contactado",
      "Interesado",
      "Negociación",
      "Cierre ganado",
      "Cierre perdido",
    ]);
    expect(state.stageValues.map((s) => s.kind)).toEqual([
      "open",
      "open",
      "qualified",
      "qualified",
      "won",
      "lost",
    ]);
    expect(state.stageValues.map((s) => s.position)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(state.stageValues.every((s) => s.pipeline === created.key)).toBe(true);
  });
});
