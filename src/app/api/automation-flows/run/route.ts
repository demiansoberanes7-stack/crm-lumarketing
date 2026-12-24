import { withManager } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { runFlowsForMessage } from "@/server/automation-flows/service";

export const dynamic = "force-dynamic";

const schema = z.object({
  conversationId: z.string().min(1).max(120),
  contactId: z.string().min(1).max(120),
  message: z.string().trim().min(1).max(2000),
});

export const POST = withManager(async (session, req: Request) => {
  const body = await schema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_body", "Datos de prueba inválidos");
  const { message, ...rest } = body.data;
  const result = await runFlowsForMessage({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    text: message,
    ...rest,
  });
  return Response.json(result);
});
