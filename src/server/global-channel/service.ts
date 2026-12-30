import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { z } from "zod";
import { sameSite } from "@/lib/global-channel/settings";
import { forgetSiteContent } from "./site-cache";
import type { SessionContext } from "@/lib/auth/session";
import { logChannelEvent, type GlobalChannelRow } from "./authorize";
import { createChannelKey, generateChannelPassword, hashChannelPassword } from "./credentials";

export type ChannelAction = "pausar" | "reactivar" | "revocar" | "regenerar_contrasena";

function serialize(channel: GlobalChannelRow) {
  return {
    id: channel.id,
    name: channel.name,
    siteUrl: channel.siteUrl,
    keyPrefix: channel.keyPrefix,
    status: channel.status as "activo" | "pausado" | "revocado",
    lastSyncAt: channel.lastSyncAt?.toISOString() ?? null,
    lastOrigin: channel.lastOrigin,
    instances: channel.lastInstanceCount,
    properties: channel.lastPropertyCount,
    createdAt: channel.createdAt.toISOString(),
  };
}

export async function listChannels(organizationId: string) {
  const rows = await getDb().select().from(schema.globalChannel)
    .where(scoped(schema.globalChannel.organizationId, organizationId))
    .orderBy(desc(schema.globalChannel.createdAt));
  return rows.map(serialize);
}

export async function getChannel(organizationId: string, id: string): Promise<GlobalChannelRow | null> {
  const [row] = await getDb().select().from(schema.globalChannel)
    .where(scoped(schema.globalChannel.organizationId, organizationId, eq(schema.globalChannel.id, id)))
    .limit(1);
  return row ?? null;
}

async function siteTaken(organizationId: string, siteUrl: string, exceptId?: string): Promise<boolean> {
  const live = await getDb().select({ id: schema.globalChannel.id, siteUrl: schema.globalChannel.siteUrl }).from(schema.globalChannel)
    .where(scoped(schema.globalChannel.organizationId, organizationId, isNull(schema.globalChannel.revokedAt)));
  return live.some((row) => row.id !== exceptId && sameSite(row.siteUrl, siteUrl));
}

/** Clave y contraseña en claro salen de aquí una sola vez; la BD guarda sus huellas. */
export async function createChannel(
  session: SessionContext,
  input: { name: string; siteUrl: string; password?: string }
) {
  // El sitio público se reconoce por su origen: dos conexiones vivas con el mismo
  // dejarían en duda cuál manda.
  if (await siteTaken(session.organizationId, input.siteUrl)) return null;
  const { key, keyHash, keyPrefix } = createChannelKey();
  const password = input.password || generateChannelPassword();
  const [row] = await getDb().insert(schema.globalChannel).values({
    id: newId("globalChannel"),
    organizationId: session.organizationId,
    name: input.name,
    siteUrl: input.siteUrl,
    keyPrefix,
    keyHash,
    passwordHash: await hashChannelPassword(password),
    createdBy: session.userId,
  }).returning();
  if (!row) throw new Error("No se pudo crear el canal");
  await logChannelEvent({ channel: row, action: "canal.creado", actorUserId: session.userId });
  return { channel: serialize(row), key, password };
}

export async function applyChannelAction(
  session: SessionContext,
  channel: GlobalChannelRow,
  action: ChannelAction,
  newPassword?: string
): Promise<{ channel: ReturnType<typeof serialize>; password?: string } | null> {
  const now = new Date();
  const password = action === "regenerar_contrasena" ? newPassword || generateChannelPassword() : undefined;
  const set = password
    ? { passwordHash: await hashChannelPassword(password) }
    : action === "revocar"
      ? { status: "revocado", revokedAt: now }
      : { status: action === "pausar" ? "pausado" : "activo" };
  const [row] = await getDb().update(schema.globalChannel)
    .set({ ...set, updatedAt: now })
    // La revocación es definitiva: la condición viaja en el UPDATE para que dos
    // administradores a la vez no puedan revivir un canal revocado.
    .where(scoped(
      schema.globalChannel.organizationId,
      session.organizationId,
      and(eq(schema.globalChannel.id, channel.id), isNull(schema.globalChannel.revokedAt))
    ))
    .returning();
  if (!row) return null;
  await logChannelEvent({ channel: row, action: `canal.${action}`, actorUserId: session.userId });
  return { channel: serialize(row), ...(password ? { password } : {}) };
}

/**
 * El sitio se mudó de dominio. La conexión sigue siendo la misma: conserva
 * claves, contacto, selección y toques; solo cambia de dónde se aceptan visitas.
 */
export async function changeChannelSite(
  session: SessionContext,
  channel: GlobalChannelRow,
  siteUrl: string
): Promise<{ channel: ReturnType<typeof serialize> } | "duplicate" | "revoked"> {
  if (await siteTaken(session.organizationId, siteUrl, channel.id)) return "duplicate";
  const [row] = await getDb().update(schema.globalChannel)
    .set({ siteUrl, lastOrigin: null, updatedAt: new Date() })
    .where(scoped(
      schema.globalChannel.organizationId,
      session.organizationId,
      and(eq(schema.globalChannel.id, channel.id), isNull(schema.globalChannel.revokedAt))
    ))
    .returning();
  if (!row) return "revoked";
  await logChannelEvent({ channel: row, action: "canal.cambiar_direccion", detail: `${channel.siteUrl} → ${siteUrl}`.slice(0, 500), actorUserId: session.userId });
  return { channel: serialize(row) };
}

/** Cuerpo de un cambio de selección, igual desde el panel del CRM que desde el sitio. */
export const channelRuleSchema = z.object({
  organizationId: z.string().min(1).max(255),
  productId: z.string().min(1).max(255).optional(),
  included: z.boolean(),
}).strict();

/** Quita o agrega un negocio completo (`productId` ausente) o una propiedad. */
export async function setChannelRule(
  actor: { userId: string | null; origin?: string | null },
  channel: GlobalChannelRow,
  input: { organizationId: string; productId?: string; included: boolean }
): Promise<boolean> {
  const db = getDb();
  if (input.productId) {
    const [product] = await db.select({ id: schema.catalogProduct.id }).from(schema.catalogProduct)
      .where(scoped(schema.catalogProduct.organizationId, input.organizationId, eq(schema.catalogProduct.id, input.productId)))
      .limit(1);
    if (!product) return false;
  } else {
    const [org] = await db.select({ id: schema.organization.id }).from(schema.organization)
      .where(eq(schema.organization.id, input.organizationId)).limit(1);
    if (!org) return false;
  }
  await db.transaction(async (tx) => {
    // El candado sobre el canal serializa dos clics simultáneos en el panel.
    await tx.select({ id: schema.globalChannel.id }).from(schema.globalChannel)
      .where(scoped(schema.globalChannel.organizationId, channel.organizationId, eq(schema.globalChannel.id, channel.id)))
      .for("update");
    // Cambiar el negocio completo descarta sus excepciones: «quitar» quita todo.
    await tx.delete(schema.globalChannelRule).where(scoped(
      schema.globalChannelRule.organizationId,
      input.organizationId,
      and(
        eq(schema.globalChannelRule.channelId, channel.id),
        input.productId ? eq(schema.globalChannelRule.productId, input.productId) : undefined
      )
    ));
    await tx.insert(schema.globalChannelRule).values({
      id: newId("globalChannelRule"),
      organizationId: input.organizationId,
      channelId: channel.id,
      productId: input.productId ?? null,
      included: input.included,
    });
  });
  forgetSiteContent(channel.id);
  await logChannelEvent({
    channel,
    action: input.included ? "seleccion.agregada" : "seleccion.quitada",
    detail: input.productId ? `propiedad ${input.productId}` : `instancia ${input.organizationId}`,
    origin: actor.origin,
    actorUserId: actor.userId,
  });
  return true;
}
