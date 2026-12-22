import { and, eq, lt } from "drizzle-orm";
import { apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { requestClientKey } from "@/lib/http/body";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { hashSecret } from "@/server/connect/auth";
import { extractChannelKey, verifyChannelPassword } from "./credentials";
import { globalChannelEnabled } from "./flag";
import { ensureGlobalChannelSchema } from "./schema";

export type GlobalChannelRow = typeof schema.globalChannel.$inferSelect;
export type ChannelContext = { channel: GlobalChannelRow; origin: string | null };

/** El sitio llama desde un solo servidor: el tope es por IP y cubre sus leads. */
const RATE_LIMIT = { windowMs: 60_000, max: 120 };
const EVENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export async function logChannelEvent(input: {
  channel: Pick<GlobalChannelRow, "id" | "organizationId">;
  action: string;
  statusCode?: number;
  origin?: string | null;
  detail?: string;
  actorUserId?: string | null;
}): Promise<void> {
  await getDb().insert(schema.globalChannelEvent).values({
    id: newId("globalChannelEvent"),
    organizationId: input.channel.organizationId,
    channelId: input.channel.id,
    action: input.action,
    statusCode: input.statusCode ?? 200,
    origin: input.origin ?? null,
    detail: (input.detail ?? "").slice(0, 500),
    actorUserId: input.actorUserId ?? null,
  });
}

/** La sincronización es periódica: sin poda, la bitácora crecería para siempre. */
export async function pruneChannelEvents(channel: GlobalChannelRow): Promise<void> {
  await getDb().delete(schema.globalChannelEvent).where(
    scoped(
      schema.globalChannelEvent.organizationId,
      channel.organizationId,
      and(
        eq(schema.globalChannelEvent.channelId, channel.id),
        lt(schema.globalChannelEvent.createdAt, new Date(Date.now() - EVENT_RETENTION_MS))
      )
    )
  );
}

/**
 * Puerta única de `/api/lumark-connect/v1/*`: clave → contraseña → estado.
 * El estado se revela (403) solo a quien ya demostró conocer la contraseña.
 */
export async function authorizeGlobalChannel(req: Request): Promise<ChannelContext | Response> {
  if (!globalChannelEnabled()) return apiError(404, "not_found", "Módulo no disponible.");
  const rate = await checkDistributedRateLimit(`global-channel:${requestClientKey(req)}`, RATE_LIMIT);
  if (!rate.allowed) return apiError(429, "rate_limited", "Demasiadas solicitudes; inténtalo en un minuto.");
  await ensureGlobalChannelSchema();

  const denied = () => apiError(401, "invalid_credentials", "Clave o contraseña del canal inválida.");
  const key = extractChannelKey(req.headers);
  if (!key) return denied();
  const [channel] = await getDb()
    .select()
    .from(schema.globalChannel)
    .where(eq(schema.globalChannel.keyHash, hashSecret(key)))
    .limit(1);
  if (!channel) return denied();

  const origin = req.headers.get("x-site-origin")?.trim().slice(0, 255) || null;
  if (!(await verifyChannelPassword(channel.passwordHash, req.headers.get("x-channel-password") ?? ""))) {
    await logChannelEvent({ channel, action: "acceso.rechazado", statusCode: 401, origin });
    return denied();
  }
  if (channel.status !== "activo") {
    await logChannelEvent({ channel, action: "acceso.rechazado", statusCode: 403, origin, detail: `Canal ${channel.status}` });
    return apiError(403, "channel_inactive", `Canal ${channel.status} por el administrador principal.`);
  }

  await getDb()
    .update(schema.globalChannel)
    .set({ lastSyncAt: new Date(), ...(origin ? { lastOrigin: origin } : {}) })
    .where(scoped(schema.globalChannel.organizationId, channel.organizationId, eq(schema.globalChannel.id, channel.id)));
  return { channel, origin };
}
