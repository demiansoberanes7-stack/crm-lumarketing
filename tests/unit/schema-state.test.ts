import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const execute = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => ({ execute }),
}));

import { ensurePipelineSchema } from "@/server/leads/pipeline-schema";
import { ensureReadSchema } from "@/server/read-schema";
import { expectedSchema, schemaIsComplete, setSchemaCompleteForTest, verifySchema } from "@/server/schema-state";
import { ensureTaskWriteSchema } from "@/server/tasks/write-schema";
import { ensureInboundSchema } from "@/server/webhooks/inbound-queue";

function fullSchema() {
  const { columns, uniqueIndexes } = expectedSchema();
  return [...columns, ...uniqueIndexes.map((name) => `index:${name}`)].map((name) => ({ name }));
}

beforeEach(() => { execute.mockReset(); });
afterEach(() => setSchemaCompleteForTest(false));

describe("comprobación del esquema al arrancar", () => {
  it("con la base completa, los respaldos no mandan ni un ALTER", async () => {
    execute.mockResolvedValueOnce(fullSchema());
    expect(await verifySchema()).toEqual([]);
    execute.mockClear();

    await Promise.all([ensureReadSchema(), ensurePipelineSchema(), ensureTaskWriteSchema(), ensureInboundSchema()]);
    expect(execute).not.toHaveBeenCalled();
  });

  it("si falta una columna, los respaldos siguen activos", async () => {
    execute.mockResolvedValueOnce(fullSchema().filter((row) => row.name !== "project_task.step_key"));
    expect(await verifySchema()).toEqual(["project_task.step_key"]);
    expect(schemaIsComplete()).toBe(false);

    execute.mockResolvedValue([]);
    await ensureTaskWriteSchema();
    expect(execute).toHaveBeenCalled();
  });
});
