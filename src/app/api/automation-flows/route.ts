import { withManager } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { FLOW_ACTIONS, FLOW_CONDITIONS, FLOW_NODE_TYPES, FLOW_TRIGGERS, type AutomationFlow } from "@/lib/automation-flows";
import { deleteAutomationFlow, getAutomationFlows, saveAutomationFlow } from "@/server/automation-flows/service";

export const dynamic = "force-dynamic";

const configSchema = z.object({
  keywords: z.array(z.string().max(120)).max(30).optional(),
  text: z.string().max(4000).optional(),
  productId: z.string().max(120).optional(),
  status: z.enum(["activo", "pausado", "cerrado", "perdido"]).nullable().optional(),
  stageId: z.string().max(120).optional(),
  delayMinutes: z.number().int().min(0).max(10080).optional(),
  emailAccountId: z.string().max(120).optional(),
  teamMemberIds: z.array(z.string().max(120)).max(50).optional(),
  manualEmails: z.array(z.string().email().max(320)).max(50).optional(),
  includeContactEmail: z.boolean().optional(),
  subject: z.string().max(998).optional(),
  body: z.string().max(10000).optional(),
});

const nodeSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(FLOW_NODE_TYPES),
  subtype: z.enum([...FLOW_TRIGGERS, ...FLOW_CONDITIONS, ...FLOW_ACTIONS] as [string, ...string[]]),
  label: z.string().min(1).max(120),
  x: z.number().min(0).max(4000),
  y: z.number().min(0).max(4000),
  config: configSchema.optional(),
});

const flowSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  nodes: z.array(nodeSchema).min(1).max(60),
  edges: z.array(z.object({
    id: z.string().min(1).max(80),
    from: z.string().min(1).max(80),
    to: z.string().min(1).max(80),
    sourceHandle: z.enum(["yes", "no"]).optional(),
  })).max(120).default([]),
});

export const GET = withManager(async (session) => {
  return Response.json({ flows: await getAutomationFlows(session.organizationId) });
});

export const PUT = withManager(async (session, req: Request) => {
  const body = await flowSchema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_flow", "Flujo inválido");
  const flow = await saveAutomationFlow(session.organizationId, body.data as AutomationFlow);
  return Response.json({ flow });
});

export const DELETE = withManager(async (session, req: Request) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return apiError(422, "invalid_flow", "Falta el id");
  await deleteAutomationFlow(session.organizationId, id);
  return Response.json({ ok: true });
});
