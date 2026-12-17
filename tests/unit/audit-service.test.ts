import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  values: vi.fn(),
}));

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));

import {
  recordAuditEvent,
  sanitizeMetadata,
} from "@/server/audit/service";
import { withDiagnosticCorrelation } from "@/server/diagnostics/context";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.values.mockResolvedValue([]);
  mocks.getDb.mockReturnValue({
    insert: () => ({ values: mocks.values }),
  });
});

describe("auditoría empresarial", () => {
  it("sanea claves sensibles y conserva contexto no sensible", () => {
    expect(
      sanitizeMetadata({
        password: "no",
        apiKey: "no",
        access_token: "no",
        webhookSecret: "no",
        authorization: "no",
        cipher: "no",
        keep: "sí",
        nested: { refreshToken: "no", stage: "Negociación" },
        list: [{ cookie: "no" }, "visible"],
      })
    ).toEqual({
      password: "[REDACTED]",
      apiKey: "[REDACTED]",
      access_token: "[REDACTED]",
      webhookSecret: "[REDACTED]",
      authorization: "[REDACTED]",
      cipher: "[REDACTED]",
      keep: "sí",
      nested: { refreshToken: "[REDACTED]", stage: "Negociación" },
      list: [{ cookie: "[REDACTED]" }, "visible"],
    });
  });

  it("registra actor, recurso, resultado y correlation ID de la operación", async () => {
    await withDiagnosticCorrelation(async () => {
      await recordAuditEvent({
        organizationId: "org_1",
        actor: { userId: "user_1" },
        action: "contact.updated",
        resourceType: "contact",
        resourceId: "contact_1",
        metadata: { token: "no", changedFields: ["name"] },
      });
    }, "corr-123");

    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org_1",
      actorType: "user",
      actorUserId: "user_1",
      action: "contact.updated",
      resourceType: "contact",
      resourceId: "contact_1",
      result: "success",
      correlationId: "corr-123",
      metadata: { token: "[REDACTED]", changedFields: ["name"] },
    }));
    const id = (mocks.values.mock.calls[0]![0] as { id: string }).id;
    expect(id).toMatch(/^aud_/);
  });

  it("admite agentes y no tumba la operación si la auditoría falla", async () => {
    mocks.values.mockRejectedValueOnce(new Error("db down"));
    await expect(
      recordAuditEvent({
        organizationId: "org_1",
        actor: { type: "agent", label: "agente-ventas" },
        action: "lead.stage_changed",
        resourceType: "lead",
        resourceId: "lead_1",
      })
    ).resolves.toBeUndefined();

    await recordAuditEvent({
      organizationId: "org_1",
      actor: { type: "agent", label: "agente-ventas" },
      action: "lead.stage_changed",
      resourceType: "lead",
      resourceId: "lead_2",
    });
    expect(mocks.values).toHaveBeenLastCalledWith(expect.objectContaining({
      actorType: "agent",
      actorLabel: "agente-ventas",
      actorUserId: null,
    }));
  });
});
