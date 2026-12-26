import { z } from "zod";
import { apiError, withAuth } from "@/lib/api";
import { CHANNEL_LABEL, isChannel, type Channel } from "@/lib/channels";
import {
  countConversations,
  listConversationPage,
  listConversations,
  parseConversationCursor,
} from "@/server/inbox/queries";
import { canManageTeam } from "@/lib/auth/team-roles";
import { errorCode } from "@/server/diagnostics/redact";

export const dynamic = "force-dynamic";

/**
 * Con `limit`, `ids` o `contact` la Bandeja pide solo lo que va a mostrar. Sin
 * ellos se conserva la lista completa, que usan otras pantallas y guiones.
 */
const pageSchema = z.object({
  channels: z.string().max(300).transform((v) => v.split(",").filter(isChannel)),
  channel: z.string().refine(isChannel).optional(),
  q: z.string().max(200).optional(),
  stage: z.string().max(255).optional(),
  advisor: z.string().max(255).optional(),
  filter: z.enum(["unread", "waiting"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(40),
  cursor: z
    .string()
    .max(300)
    .transform((v, ctx) => {
      const cursor = parseConversationCursor(v);
      if (!cursor) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Cursor inválido" });
      return cursor ?? undefined;
    })
    .optional(),
  ids: z.string().max(30_000).transform((v) => v.split(",").filter(Boolean).slice(0, 100)).optional(),
  contact: z.string().max(255).optional(),
  counts: z.literal("1").optional(),
});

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

  const access = { userId: session.userId, admin: canManageTeam(session.role) };
  const params = url.searchParams;

  try {
    if (params.has("limit") || params.has("ids") || params.has("contact")) {
      const parsed = pageSchema.safeParse(Object.fromEntries(params));
      if (!parsed.success) return apiError(400, "invalid_query", "Filtros de la Bandeja inválidos");
      const { limit, cursor, ids, contact, counts, ...rest } = parsed.data;
      const filters = { ...rest, channel: rest.channel as Channel | undefined };
      const [page, totals] = await Promise.all([
        listConversationPage(
          session.organizationId,
          filters,
          { limit: ids ? 200 : limit, cursor, ids, contactId: contact },
          access
        ),
        counts ? countConversations(session.organizationId, filters, access) : undefined,
      ]);
      return Response.json({ ...page, counts: totals });
    }
    const conversations = await listConversations(
      session.organizationId,
      since && !Number.isNaN(since.getTime()) ? since : undefined,
      channelParam ? (channelParam as Channel) : undefined,
      access
    );
    return Response.json({ conversations });
  } catch (error) {
    const code = errorCode(error);
    console.error("[inbox] conversation list query failed", {
      organizationId: session.organizationId,
      databaseCode: code,
    });
    throw error;
  }
});
