import { apiError } from "@/lib/api";
import { CHANNEL_LABEL, isChannel, type Channel } from "@/lib/channels";
import { listConversations } from "@/modules/conversations/public";
import { authorizationScope } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";
import { errorCode } from "@/server/diagnostics/redact";

export const dynamic = "force-dynamic";

export const GET = withBusinessContext("conversations:access", async (tenant, req: Request) => {
  const url = new URL(req.url);
  const sinceParam = url.searchParams.get("since");
  const since = sinceParam ? new Date(sinceParam) : undefined;

  // 053: el desplegable de envío de cotizaciones pide sólo un canal.
  const channelParam = url.searchParams.get("channel");
  if (channelParam !== null && !isChannel(channelParam)) {
    return apiError(
      400,
      "invalid_channel",
      `Canal desconocido: ${channelParam}. Usa uno de ${Object.keys(CHANNEL_LABEL).join(", ")}`
    );
  }
  const readScope = authorizationScope(tenant, "conversations:read");

  try {
    const conversations = await listConversations(
      tenant.organizationId,
      since && !Number.isNaN(since.getTime()) ? since : undefined,
      channelParam ? (channelParam as Channel) : undefined,
      { userId: tenant.userId, admin: readScope.mode === "all" }
    );
    return Response.json({ conversations });
  } catch (error) {
    const code = errorCode(error);
    console.error("[inbox] conversation list query failed", {
      organizationId: tenant.organizationId,
      databaseCode: code,
    });
    throw error;
  }
});
