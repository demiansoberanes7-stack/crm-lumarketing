import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  contactRows: [] as Record<string, unknown>[],
  updates: [] as Array<{ table: unknown; values: Record<string, unknown>; scoped: boolean }>,
  delete: vi.fn(),
}));

vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  getDb: () => ({
    select: () => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.where = () => chain;
      chain.limit = async () => mocks.contactRows;
      return chain;
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        const update = { table, values, scoped: false };
        mocks.updates.push(update);
        return { where: async () => { update.scoped = true; return []; } };
      },
    }),
    delete: mocks.delete,
  }),
}));
vi.mock("@/server/read-schema", () => ({ ensureReadSchema: vi.fn(async () => undefined) }));

import { schema } from "@/lib/db";
import { deleteContact } from "@/server/contacts";

describe("retirar cliente del directorio conserva su historial de bandeja", () => {
  beforeEach(() => {
    mocks.contactRows = [{ id: "ct_1", organizationId: "org_1", archivedAt: null }];
    mocks.updates = [];
    mocks.delete.mockReset();
  });

  it("archiva el contacto en lugar de borrar la fila referenciada por la conversación", async () => {
    const result = await deleteContact("org_1", "ct_1");

    expect(result).toEqual({ ok: true, deleted: true });
    expect(mocks.updates).toHaveLength(1);
    expect(mocks.updates[0]).toMatchObject({ table: schema.contact, scoped: true });
    expect(mocks.updates[0]?.values.archivedAt).toBeInstanceOf(Date);
    expect(mocks.updates[0]?.values.updatedAt).toBeInstanceOf(Date);
    expect(mocks.delete).not.toHaveBeenCalled();
  });
});
