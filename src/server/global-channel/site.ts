import { desc, eq, isNull, sql } from "drizzle-orm";
import { apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { siteOrigin, type SiteSettings } from "@/lib/global-channel/settings";
import { requestClientKey } from "@/lib/http/body";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { logChannelEvent, type ChannelContext, type GlobalChannelRow } from "./authorize";
import { globalChannelEnabled } from "./flag";
import { channelSelection } from "./inventory";
import { siteContent } from "./site-cache";
import { ensureGlobalChannelSchema } from "./schema";
import { channelWhatsapp } from "./whatsapp";

/**
 * Superficie para un sitio ESTÁTICO (GitHub Pages): el navegador habla directo
 * con el CRM. La página pública no lleva credenciales; se reconoce por su
 * `Origin` y solo lee lo publicado, manda solicitudes y cuenta toques. `Origin`
 * se puede falsificar fuera de un navegador, así que nada privado depende de él.
 */
async function channelByOrigin(origin: string | null): Promise<GlobalChannelRow | null> {
  if (!origin) return null;
  const rows = await getDb().select().from(schema.globalChannel)
    .where(isNull(schema.globalChannel.revokedAt))
    .orderBy(desc(schema.globalChannel.createdAt));
  return rows.find((row) => siteOrigin(row.siteUrl) === origin) ?? null;
}

function withCors(response: Response, origin: string): Response {
  response.headers.set("access-control-allow-origin", origin);
  response.headers.append("vary", "Origin");
  return response;
}

/** Responde al sitio registrado, también con sus errores; a otros orígenes, 403 sin CORS. */
export function siteRoute(handler: (req: Request, ctx: ChannelContext) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (!globalChannelEnabled()) return apiError(404, "not_found", "Módulo no disponible.");
    await ensureGlobalChannelSchema();
    const origin = req.headers.get("origin");
    const channel = await channelByOrigin(origin);
    if (!origin || !channel) return apiError(403, "unknown_site", "Este sitio no está conectado al CRM.");
    try {
      return withCors(await handler(req, { channel, origin }), origin);
    } catch (error) {
      console.error("[global-channel] la petición del sitio falló:", error);
      return withCors(apiError(500, "internal", "No se pudo completar la operación."), origin);
    }
  };
}

/** Igual que `siteRoute`, solo con el canal activo: pausar apaga el sitio público. */
export function publicSiteRoute(
  limit: { name: string; perVisitor: number; shared: number },
  handler: (req: Request, ctx: ChannelContext) => Promise<Response>
) {
  return siteRoute(async (req, ctx) => {
    if (ctx.channel.status !== "activo") {
      return apiError(403, "channel_inactive", "Canal pausado por el administrador principal.");
    }
    // Sin proxy de confianza todos los visitantes comparten la misma llave.
    const visitor = requestClientKey(req);
    const rate = await checkDistributedRateLimit(`global-site:${limit.name}:${visitor}`, {
      windowMs: 60_000,
      max: visitor === "unknown" ? limit.shared : limit.perVisitor,
    });
    if (!rate.allowed) return apiError(429, "rate_limited", "Demasiadas solicitudes; inténtalo en un minuto.");
    return handler(req, ctx);
  });
}

/** Preflight del navegador. */
export const siteOptions = siteRoute(async () =>
  new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
      "access-control-allow-headers": "content-type, x-channel-key, x-channel-password",
      "access-control-max-age": "600",
    },
  })
);

export async function siteView({ channel, origin }: ChannelContext) {
  const [{ instances, team }, whatsapp] = await Promise.all([
    siteContent(channel, async ({ instances: fresh }) => {
      await getDb().update(schema.globalChannel)
        .set({
          lastSyncAt: new Date(),
          lastOrigin: origin,
          lastInstanceCount: fresh.length,
          lastPropertyCount: fresh.reduce((total, instance) => total + instance.properties.length, 0),
        })
        .where(scoped(schema.globalChannel.organizationId, channel.organizationId, eq(schema.globalChannel.id, channel.id)));
    }),
    channelWhatsapp(channel),
  ]);
  return { ok: true, whatsapp, instances, team, settings: channel.settings };
}

/** Solo cuenta lo que el sitio muestra ahora: nadie llena la tabla con ids ajenos. */
export async function countSiteClick(ctx: ChannelContext, productId: string): Promise<void> {
  const { instances } = await siteView(ctx);
  const owner = instances.find((instance) => instance.properties.some((item) => item.id === productId));
  if (!owner) return;
  await getDb().insert(schema.globalChannelClick)
    .values({ organizationId: owner.id, channelId: ctx.channel.id, productId, total: 1 })
    .onConflictDoUpdate({
      target: [schema.globalChannelClick.channelId, schema.globalChannelClick.productId],
      set: { total: sql`${schema.globalChannelClick.total} + 1` },
    });
}

/** Todo lo que pinta el panel del sitio. */
export async function sitePanel(channel: GlobalChannelRow) {
  const [selection, clicks, whatsapp] = await Promise.all([
    channelSelection(channel),
    getDb().select({ productId: schema.globalChannelClick.productId, total: schema.globalChannelClick.total })
      .from(schema.globalChannelClick)
      .where(eq(schema.globalChannelClick.channelId, channel.id)),
    channelWhatsapp(channel),
  ]);
  const totals = new Map(clicks.map((row) => [row.productId, row.total]));
  return {
    ok: true,
    name: channel.name,
    keyPrefix: channel.keyPrefix,
    lastSyncAt: channel.lastSyncAt?.toISOString() ?? null,
    whatsapp,
    settings: channel.settings,
    instances: selection.map((instance) => ({
      ...instance,
      properties: instance.properties.map((item) => ({ ...item, clicks: totals.get(item.id) ?? 0 })),
    })),
  };
}

/** Guarda las secciones enviadas y conserva las demás. */
export async function saveSiteSettings(
  { channel, origin }: ChannelContext,
  settings: SiteSettings,
  actorUserId: string | null = null
): Promise<GlobalChannelRow> {
  const [row] = await getDb().update(schema.globalChannel)
    .set({
      settings: sql`${schema.globalChannel.settings} || ${JSON.stringify(settings)}::text::jsonb`,
      updatedAt: new Date(),
    })
    .where(scoped(schema.globalChannel.organizationId, channel.organizationId, eq(schema.globalChannel.id, channel.id)))
    .returning();
  if (!row) throw new Error("El canal ya no existe");
  await logChannelEvent({ channel, action: "sitio.configurado", origin, detail: Object.keys(settings).join(", "), actorUserId });
  return row;
}
