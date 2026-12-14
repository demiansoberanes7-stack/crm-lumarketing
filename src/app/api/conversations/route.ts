import { withAuth } from "@/lib/api";
import { CHANNEL_LABEL, isChannel, type Channel } from "@/lib/channels";
import { listConversations } from "@/server/inbox/queries";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  const sinceParam = url.searchParams.get("since");
  const since = sinceParam ? new Date(sinceParam) : undefined;

  // 053: el desplegable de envío de cotizaciones pide sólo un canal.
  const channelParam = url.searchParams.get("channel");
  if (channelParam !== null && !isChannel(channelParam)) {
    return Response.json(
      {
        error: {
          code: "invalid_channel",
          message: `Canal desconocido: ${channelParam}. Usa uno de ${Object.keys(CHANNEL_LABEL).join(", ")}`,
        },
      },
      { status: 400 }
    );
  }

  try {
    const conversations = await listConversations(
      session.organizationId,
      since && !Number.isNaN(since.getTime()) ? since : undefined,
      channelParam ? (channelParam as Channel) : undefined,
      { userId: session.userId, admin: canManageTeam(session.role) }
    );
    return Response.json({ conversations });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "unknown")
      : "unknown";
    console.error("[inbox] conversation list query failed", {
      organizationId: session.organizationId,
      databaseCode: code,
    });
    throw error;
  }
});
