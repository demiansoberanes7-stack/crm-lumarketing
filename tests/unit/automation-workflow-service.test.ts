import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { newId } from "@/lib/db/ids";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { AutomationFlow } from "@/lib/automation-flows";
import { getAutomationFlows, getAutomationWorkflowDrafts, publishAutomationFlow, saveAutomationFlow } from "@/server/automation-flows/service";

const enabled = process.env.AUTOMATION_WORKFLOW_DB_TEST === "zorro_test";
const organizationIds = [newId("organization"), newId("organization")];
const ownerUserIds = [randomUUID(), randomUUID()];
const workflowKey = `flow_prompt37_${newId("automationExecution")}`;
const legacyWorkflowKey = `legacy_${newId("automationExecution")}`;
const baseFlow: AutomationFlow = {
  id: workflowKey,
  name: "Prompt 37 draft",
  enabled: true,
  nodes: [
    { id: "trigger-1", type: "trigger" as const, subtype: "message_keyword", label: "Keyword", x: 0, y: 0, config: { keywords: ["hola"] } },
    { id: "action-1", type: "action" as const, subtype: "reply", label: "Reply", x: 300, y: 0, config: { text: "Hola" } },
  ],
  edges: [{ id: "edge-1", from: "trigger-1", to: "action-1" }],
};

describe.skipIf(!enabled)("automation workflows — migración e integración PostgreSQL zorro_test", () => {
  beforeAll(async () => {
    if (!enabled) return;
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.pathname !== "/zorro_test" || !["postgres", "localhost", "127.0.0.1"].includes(url.hostname)) {
      throw new Error("AUTOMATION_WORKFLOW_DB_TEST solo permite DATABASE_URL hacia zorro_test local.");
    }
    await getDb().insert(schema.organization).values(organizationIds.map((id, index) => ({
      id,
      name: `Automation workflow test ${index + 1}`,
      slug: id,
    })));
    await getDb().insert(schema.user).values(ownerUserIds.map((id, index) => ({
      id,
      name: `Automation owner ${index + 1}`,
      email: `${id}@example.test`,
    })));
    await getDb().insert(schema.member).values(organizationIds.map((organizationId, index) => ({
      id: newId("member"),
      organizationId,
      userId: ownerUserIds[index]!,
      role: "owner",
    })));
    await getDb().insert(schema.integration).values({
      id: newId("integration"),
      organizationId: organizationIds[1]!,
      provider: "automation_flows",
      credentials: { flows: [{
        id: legacyWorkflowKey,
        name: "Legacy publicado",
        enabled: true,
        nodes: [
          { id: "trigger-legacy", type: "trigger", subtype: "message_keyword", label: "Trigger", x: 0, y: 0, config: { keywords: ["hola"] } },
          { id: "action-legacy", type: "action", subtype: "reply", label: "Reply", x: 250, y: 0, config: { text: "Hola" } },
        ],
        edges: [{ id: "edge-legacy", from: "trigger-legacy", to: "action-legacy" }],
      }] },
    });
  });

  afterAll(async () => {
    if (!enabled) return;
    for (const organizationId of organizationIds) {
      await getDb().delete(schema.integration).where(
        scoped(schema.integration.organizationId, organizationId, eq(schema.integration.provider, "automation_flows"))
      );
      await getDb().delete(schema.automationWorkflow).where(
        scoped(schema.automationWorkflow.organizationId, organizationId)
      );
      await getDb().delete(schema.organization).where(eq(schema.organization.id, organizationId));
    }
    await getDb().delete(schema.user).where(inArray(schema.user.id, ownerUserIds));
  });

  it("mantiene borrador separado, publica snapshots y aísla el workflow entre tenants", async () => {
    await saveAutomationFlow(organizationIds[0]!, baseFlow, ownerUserIds[0]!);
    expect((await getAutomationFlows(organizationIds[0]!)).some((flow) => flow.id === workflowKey)).toBe(false);

    const firstPublication = await publishAutomationFlow(organizationIds[0]!, workflowKey, ownerUserIds[0]!);
    expect(firstPublication?.name).toBe(baseFlow.name);
    const published = (await getAutomationFlows(organizationIds[0]!)).find((flow) => flow.id === workflowKey);
    expect(published).toMatchObject({
      name: baseFlow.name,
      executionActorUserId: ownerUserIds[0],
      executionActorRole: "owner",
    });
    await getDb().update(schema.member).set({ role: "member" }).where(
      scoped(schema.member.organizationId, organizationIds[0]!, eq(schema.member.userId, ownerUserIds[0]!))
    );
    expect((await getAutomationFlows(organizationIds[0]!)).some((flow) => flow.id === workflowKey)).toBe(false);
    await getDb().update(schema.member).set({ role: "owner" }).where(
      scoped(schema.member.organizationId, organizationIds[0]!, eq(schema.member.userId, ownerUserIds[0]!))
    );

    await saveAutomationFlow(organizationIds[0]!, { ...baseFlow, name: "Prompt 37 updated draft" }, ownerUserIds[0]!);
    const drafts = await getAutomationWorkflowDrafts(organizationIds[0]!);
    expect(drafts.find((entry) => entry.flow.id === workflowKey)).toMatchObject({
      flow: { name: "Prompt 37 updated draft" },
      workflowState: "active",
      publishedVersion: 1,
      draftVersion: 3,
    });
    expect((await getAutomationFlows(organizationIds[0]!)).find((flow) => flow.id === workflowKey)?.name).toBe(baseFlow.name);
    await saveAutomationFlow(organizationIds[1]!, { ...baseFlow, name: "Tenant 2 isolated draft" }, ownerUserIds[1]!);
    expect((await getAutomationWorkflowDrafts(organizationIds[1]!)).find((entry) => entry.flow.id === workflowKey)?.flow.name)
      .toBe("Tenant 2 isolated draft");

    const [parent] = await getDb().select({ id: schema.automationWorkflow.id })
      .from(schema.automationWorkflow)
      .where(scoped(schema.automationWorkflow.organizationId, organizationIds[0]!, eq(schema.automationWorkflow.workflowKey, workflowKey)))
      .limit(1);
    let crossTenantConstraint = "";
    try {
      await getDb().insert(schema.automationWorkflowVersion).values({
        id: newId("automationWorkflowVersion"),
        organizationId: organizationIds[1]!,
        workflowId: parent!.id,
        version: 999,
        state: "draft",
        definition: baseFlow,
        definitionSha256: "a".repeat(64),
      });
    } catch (error) {
      const typed = error as { code?: string; cause?: { code?: string } };
      crossTenantConstraint = typed.code ?? typed.cause?.code ?? "";
    }
    expect(crossTenantConstraint).toBe("23503");

    await publishAutomationFlow(organizationIds[0]!, workflowKey, ownerUserIds[0]!);
    expect((await getAutomationFlows(organizationIds[0]!)).find((flow) => flow.id === workflowKey)?.name).toBe("Prompt 37 updated draft");
    const versions = await getDb().select({
      version: schema.automationWorkflowVersion.version,
      state: schema.automationWorkflowVersion.state,
      definition: schema.automationWorkflowVersion.definition,
    })
      .from(schema.automationWorkflowVersion)
      .where(and(
        eq(schema.automationWorkflowVersion.organizationId, organizationIds[0]!),
        eq(schema.automationWorkflowVersion.workflowId, (await getDb().select({ id: schema.automationWorkflow.id })
          .from(schema.automationWorkflow)
          .where(scoped(schema.automationWorkflow.organizationId, organizationIds[0]!, eq(schema.automationWorkflow.workflowKey, workflowKey)))
          .limit(1))[0]!.id)
      ));
    expect(versions.sort((a, b) => a.version - b.version).map((row) => row.state)).toEqual(["published", "superseded", "published", "draft"]);
    expect(versions.find((row) => row.version === 1)?.definition).toMatchObject({ name: "Prompt 37 draft" });
  });

  it("importa flujos legacy preservando el ID y el estado activo", async () => {
    const active = await getAutomationFlows(organizationIds[1]!);
    expect(active.some((flow) => flow.id === legacyWorkflowKey && flow.name === "Legacy publicado")).toBe(true);
    const draft = await getAutomationWorkflowDrafts(organizationIds[1]!);
    expect(draft.find((entry) => entry.flow.id === legacyWorkflowKey)).toMatchObject({
      workflowState: "active",
      publishedVersion: 1,
      draftVersion: 2,
    });
  });
});
