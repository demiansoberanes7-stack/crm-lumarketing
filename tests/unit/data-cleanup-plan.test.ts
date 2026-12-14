import { describe, expect, it } from "vitest";
import { schema } from "@/lib/db";
import { buildCleanupPlan, CrossOrganizationCascadeError } from "@/server/data-cleanup";

function fakeTx(rowsByTable: Map<unknown, Record<string, unknown>[]>) {
  return {
    select: () => ({
      from: (table: unknown) => ({
        where: async () => rowsByTable.get(table) ?? [],
      }),
    }),
  };
}

describe("plan de limpieza", () => {
  it("incluye y cuenta las cascadas aunque no pasen el filtro de fechas", async () => {
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    const rows = new Map<unknown, Record<string, unknown>[]>([
      [schema.contact, [{ id: "ct_1", organizationId: "org_1", createdAt }]],
      [schema.conversation, [{ id: "cv_1", organizationId: "org_1", contactId: "ct_1" }]],
      [schema.message, [{ id: "msg_1", organizationId: "org_1", conversationId: "cv_1" }]],
    ]);

    const plan = await buildCleanupPlan(fakeTx(rows), "org_1", ["contacts"], createdAt, createdAt);

    expect(plan.records.contacts).toHaveLength(1);
    expect(plan.records.conversations).toHaveLength(1);
    expect(plan.records.messages).toHaveLength(1);
    expect(plan.directCounts).toEqual({ contacts: 1 });
    expect(plan.cascadeCounts).toMatchObject({ conversations: 1, messages: 1 });
    expect(plan.totalCount).toBe(3);
  });

  it("bloquea una cascada que alcanzaría otra organización", async () => {
    const rows = new Map<unknown, Record<string, unknown>[]>([
      [schema.contact, [{ id: "ct_1", organizationId: "org_1" }]],
      [schema.conversation, [{ id: "cv_other", organizationId: "org_2", contactId: "ct_1" }]],
    ]);

    await expect(buildCleanupPlan(fakeTx(rows), "org_1", ["contacts"], null, null))
      .rejects.toBeInstanceOf(CrossOrganizationCascadeError);
  });
});
