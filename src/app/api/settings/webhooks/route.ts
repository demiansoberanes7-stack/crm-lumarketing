import { z } from "zod";
import { parseBody, withOwner, apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { AVAILABLE_EVENTS, EVENT_LABELS } from "@/lib/webhook-events";
import { sealSecretValue } from "@/lib/credentials/vault";
import { validateWebhookUrl } from "@/server/webhooks/url";

export const dynamic = "force-dynamic";

/** GET — listar webhooks de la organización */
export const GET = withOwner(async (session) => {
  const db = getDb();
  const webhooks = await db
    .select()
    .from(schema.outboundWebhook)
    .where(scoped(schema.outboundWebhook.organizationId, session.organizationId))
    .orderBy(schema.outboundWebhook.createdAt);

  return Response.json({
    webhooks: webhooks.map((w) => ({
      id: w.id,
      name: w.name,
      url: w.url,
      events: w.events,
      active: w.active,
      createdAt: w.createdAt,
      hasSecret: Boolean(w.secretCipher && w.secretIv && w.secretTag),
    })),
    availableEvents: AVAILABLE_EVENTS,
    eventLabels: EVENT_LABELS,
  });
});

const postSchema = z.object({
  name: z.string().min(1).max(200),
  url: z.string().url().max(1024),
  secret: z.string().max(256).optional(),
  // Contra el catálogo, no contra `z.string()`: antes cualquiera podía
  // suscribirse a `banana.created` y quedarse preguntando por qué nunca
  // llega nada. `"*"` se mantiene como atajo de "recibir todo".
  events: z
    .array(z.union([z.enum(AVAILABLE_EVENTS), z.literal("*")]))
    .min(1),
});

/** POST — crear webhook */
export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;

  const url = await validateWebhookUrl(body.data.url).catch((err: unknown) => err);
  if (url instanceof Error) return apiError(422, "invalid_url", url.message);

  const id = newId("outboundWebhook");
  const db = getDb();

  // If secret provided, encrypt it
  let secretCipher: string | null = null;
  let secretIv: string | null = null;
  let secretTag: string | null = null;

  if (body.data.secret) {
    const enc = sealSecretValue(body.data.secret);
    secretCipher = enc.cipher;
    secretIv = enc.iv;
    secretTag = enc.tag;
  }

  await db.insert(schema.outboundWebhook).values({
    id,
    organizationId: session.organizationId,
    name: body.data.name,
    url: body.data.url,
    secretCipher,
    secretIv,
    secretTag,
    events: body.data.events,
    active: true,
  });

  return Response.json({ ok: true, webhookId: id }, { status: 201 });
});
