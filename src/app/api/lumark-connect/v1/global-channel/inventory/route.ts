import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { authorizeGlobalChannel, logChannelEvent, pruneChannelEvents } from "@/server/global-channel/authorize";
import { channelWhatsapp } from "@/server/global-channel/whatsapp";
import { globalInventory } from "@/server/global-channel/inventory";

export const dynamic = "force-dynamic";

/** GET /api/lumark-connect/v1/global-channel/inventory */
export async function GET(req: Request): Promise<Response> {
  const ctx = await authorizeGlobalChannel(req);
  if (ctx instanceof Response) return ctx;
  const { channel, origin } = ctx;
  const instances = await globalInventory(channel);
  const properties = instances.reduce((total, instance) => total + instance.properties.length, 0);
  await getDb()
    .update(schema.globalChannel)
    .set({ lastInstanceCount: instances.length, lastPropertyCount: properties })
    .where(scoped(schema.globalChannel.organizationId, channel.organizationId, eq(schema.globalChannel.id, channel.id)));
  await logChannelEvent({
    channel,
    action: "inventario.sincronizado",
    origin,
    detail: `${instances.length} instancias, ${properties} propiedades`,
  });
  await pruneChannelEvents(channel);
  return Response.json({ ok: true, whatsapp: await channelWhatsapp(channel.organizationId), instances }, { headers: { "cache-control": "no-store" } });
}
