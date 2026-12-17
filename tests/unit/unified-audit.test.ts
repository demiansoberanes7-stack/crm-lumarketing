import { describe, expect, it } from "vitest";
import { toAuditRecordInput } from "@/server/audit/unified";

describe("auditoría unificada IA/MCP", () => {
  it("traduce actor, resultado y correlación al contrato empresarial", () => {
    const input = toAuditRecordInput({
      organizationId: "org_1",
      actor: { type: "agent", id: "user_1", label: "cli-mcp" },
      action: "mcp.contact.create",
      resourceType: "mcp:contacts",
      resourceId: "cliente_1",
      result: "failure",
      correlationId: "corr_1",
      metadata: { scope: "crm.write" },
    });

    expect(input).toMatchObject({
      organizationId: "org_1",
      action: "mcp.contact.create",
      resourceType: "mcp:contacts",
      resourceId: "cliente_1",
      result: "failure",
      correlationId: "corr_1",
      actor: { type: "agent", userId: "user_1", label: "cli-mcp" },
      metadata: { scope: "crm.write" },
    });
  });

  it("por defecto es éxito del sistema sin metadata", () => {
    expect(toAuditRecordInput({
      organizationId: "org_1",
      action: "agent.turn_completed",
      resourceType: "agent_turn",
    })).toMatchObject({
      result: "success",
      actor: { type: "system" },
      metadata: null,
    });
  });
});
