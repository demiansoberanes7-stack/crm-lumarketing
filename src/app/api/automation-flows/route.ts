import { apiError, parseBody, withPermission } from "@/lib/api";
import { automationFlowDefinitionSchema } from "@/lib/automation-workflows";
import type { AutomationFlow } from "@/lib/automation-flows";
import {
  deleteAutomationFlow,
  getAutomationWorkflowDrafts,
  saveAutomationFlow,
} from "@/server/automation-flows/service";

export const dynamic = "force-dynamic";

export const GET = withPermission("settings:read", async (session) => {
  const drafts = await getAutomationWorkflowDrafts(session.organizationId);
  return Response.json({
    flows: drafts.map((entry) => entry.flow),
    workflowMeta: Object.fromEntries(drafts.map((entry) => [entry.flow.id, {
      state: entry.workflowState,
      draftVersion: entry.draftVersion,
      publishedVersion: entry.publishedVersion,
    }])),
  });
});

export const PUT = withPermission("settings:write", async (session, req: Request) => {
  const body = await parseBody(req, automationFlowDefinitionSchema);
  if (!body.ok) return body.response;
  try {
    const flow = await saveAutomationFlow(session.organizationId, body.data as AutomationFlow, session.userId);
    return Response.json({ flow });
  } catch (error) {
    return apiError(422, "invalid_flow", error instanceof Error ? error.message : "Flujo inválido");
  }
});

export const DELETE = withPermission("settings:write", async (session, req: Request) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return apiError(422, "invalid_flow", "Falta el id");
  await deleteAutomationFlow(session.organizationId, id, session.userId);
  return Response.json({ ok: true });
});
