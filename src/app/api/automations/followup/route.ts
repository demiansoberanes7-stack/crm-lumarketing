import { advisorId } from "@/server/auth/advisor-scope";
import { parseBody, withAuth } from "@/lib/api";
import { getConversation } from "@/server/inbox/queries";
import { getIntegration } from "@/server/integrations";
import { findAutomationRule } from "@/server/automation-rules";
import { enqueueFollowUp } from "@/server/automation-queue";
import { z } from "zod";

export const dynamic = "force-dynamic";

/**
 * POST /api/automations/followup
 * Manually trigger a follow-up workflow for a given conversation.
 */
export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, z.object({
    conversationId: z.string().min(1).max(255),
    delayHours: z.number().int().min(0).max(8760).optional(),
  }));
  if (!body.ok) return body.response;

  // `getConversation` ya limita al asesor a los clientes que tiene asignados.
  const conv = await getConversation(session.organizationId, body.data.conversationId, {
    userId: session.userId,
    admin: !advisorId(session),
  });
  if (!conv) {
    return Response.json({ error: "Conversación no encontrada" }, { status: 404 });
  }

  const integration = await getIntegration(session.organizationId, "automation_rules");
  const rule = findAutomationRule(integration?.credentials?.rules, "followup-3d");
  const delayHours = body.data.delayHours ?? rule?.delayHours ?? 72;

  const executionId = await enqueueFollowUp({
    organizationId: session.organizationId,
    conversationId: body.data.conversationId,
    delayHours,
    triggeredBy: "manual",
  });
  return Response.json({ ok: true, executionId, scheduled: true });
});
