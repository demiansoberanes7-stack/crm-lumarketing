import { beforeEach, describe, expect, it, vi } from "vitest";

const { session, events, rowsByTable, transaction } = vi.hoisted(() => {
  const events: Array<{ kind: string; table?: unknown; values?: Record<string, unknown> }> = [];
  const rowsByTable = new Map<unknown, Record<string, unknown>[]>();
  const tx = {
    execute: vi.fn(async () => []),
    select: () => ({
      from: (table: unknown) => ({
        where: async () => rowsByTable.get(table) ?? [],
      }),
    }),
    insert: (table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        events.push({ kind: "backup", table, values });
      },
    }),
    delete: (table: unknown) => ({
      where: async () => {
        events.push({ kind: "delete", table });
      },
    }),
  };
  const ownerSession = { userId: "user_1", organizationId: "org_1", role: "owner" };
  const transaction = vi.fn(async (callback: (transactionClient: typeof tx) => Promise<unknown>) => callback(tx));
  return {
    session: ownerSession,
    events,
    rowsByTable,
    transaction,
  };
});

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    withOwner: (handler: (authSession: typeof session, ...args: unknown[]) => Promise<Response>) =>
      (...args: unknown[]) => handler(session, ...args),
  };
});

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return { ...actual, getDb: () => ({ transaction }) };
});

vi.mock("@/lib/crypto", () => ({
  encryptSecret: (value: string) => ({ cipher: `test:${value}`, iv: "iv", tag: "tag" }),
}));

vi.mock("@/server/backups/service", () => ({
  requireVerifiedBackupBeforeCleanup: vi.fn(async () => undefined),
}));

import { POST } from "@/app/api/admin/data-cleanup/route";
import { schema } from "@/lib/db";

describe("POST /api/admin/data-cleanup", () => {
  beforeEach(() => {
    events.length = 0;
    rowsByTable.clear();
    transaction.mockClear();
    rowsByTable.set(schema.contact, [{
      id: "ct_1",
      organizationId: "org_1",
      name: "Cliente confidencial",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
    }]);
  });

  it("cifra la captura antes del DELETE y no mantiene filas en claro", async () => {
    const response = await POST(new Request("https://crm.test/api/admin/data-cleanup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        allDates: true,
        tables: ["contacts"],
        confirmations: ["DELETE_DATABASE_RECORDS", "ACCEPT_CASCADE_DELETE", "ACCEPT_IRREVERSIBLE_DELETE"],
      }),
    }));

    expect(response.status).toBe(200);
    const backupIndex = events.findIndex((event) => event.kind === "backup");
    const contactDeleteIndex = events.findIndex((event) => event.kind === "delete" && event.table === schema.contact);
    expect(backupIndex).toBeGreaterThanOrEqual(0);
    expect(contactDeleteIndex).toBeGreaterThan(backupIndex);
    const backup = events[backupIndex]!.values!;
    expect(backup.records).toEqual({});
    expect(backup.recordsCiphertext).toEqual(expect.stringContaining("test:"));
    expect(backup.recordCount).toBe(1);
    await expect(response.json()).resolves.toMatchObject({ deleted: 1, backupUrl: expect.any(String) });
  });

  it("rechaza la eliminación si faltan las tres confirmaciones y no inicia transacción", async () => {
    const response = await POST(new Request("https://crm.test/api/admin/data-cleanup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ allDates: true, tables: ["contacts"] }),
    }));

    expect(response.status).toBe(422);
    expect(transaction).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });

  it("rechaza confirmaciones incompletas o fuera de orden antes de tocar la base", async () => {
    const response = await POST(new Request("https://crm.test/api/admin/data-cleanup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        allDates: true,
        tables: ["contacts"],
        confirmations: ["DELETE_DATABASE_RECORDS", "ACCEPT_IRREVERSIBLE_DELETE", "ACCEPT_CASCADE_DELETE"],
      }),
    }));

    expect(response.status).toBe(428);
    expect(transaction).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });
});
