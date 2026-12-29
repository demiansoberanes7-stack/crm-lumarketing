import { providerFetch } from "@/server/providers/fetch";
import { createHash } from "node:crypto";
import { and, count, eq, isNull, ne, sql } from "drizzle-orm";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { getEnv } from "@/lib/env";
import { EVENTS, isEventType } from "@/lib/notifications/catalog";
import { DEFAULT_PUSH, describeDevice, pushPreferenceSchema, type PushDevice, type PushPreferences, type SubscriptionInput } from "@/lib/notifications/push";
import type { SessionContext } from "@/lib/auth/session";
import { featureOn } from "@/server/features";
import { publish } from "@/server/events/bus";
import { hostListed } from "@/server/net/address";

type Person = Pick<SessionContext, "organizationId" | "userId">;
type NotificationRow = typeof schema.notification.$inferSelect;
const d = schema.pushDevice;
const MAX_DEVICES = 10;
const TIMEOUT_MS = 8_000;
const TTL_SECONDS = 24 * 3600;

export const pushEnabled = () => featureOn("push");

/** Los servicios de Apple, Google, Mozilla y Microsoft. Otra dirección haría que el servidor llame a donde alguien quiera. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^([\w-]+\.)?push\.apple\.com$/, /^([\w-]+\.)*push\.services\.mozilla\.com$/, /^([\w-]+\.)*notify\.windows\.com$/];
export function pushEndpointAllowed(endpoint: string): boolean {
  const url = new URL(endpoint);
  if (hostListed(process.env.PUSH_TRUSTED_HOSTS, url.hostname)) return true;
  return url.protocol === "https:" && !url.port && !url.username && SERVICES.some((service) => service.test(url.hostname));
}
const hash = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");

type Keys = { publicKey: string; privateKey: string };
let cachedKeys: Keys | null = null;
/** La clave se crea sola la primera vez y la privada se guarda cifrada: nadie tiene que copiarla a un panel. */
export async function pushKeys(): Promise<Keys> {
  if (cachedKeys) return cachedKeys;
  const k = schema.pushKey;
  const read = async () => (await getDb().select().from(k).where(eq(k.id, "vapid")).limit(1))[0];
  let row = await read();
  if (!row) {
    const fresh = generateVAPIDKeys();
    const secret = encryptSecret(fresh.privateKey);
    await getDb().insert(k).values({ id: "vapid", publicKey: fresh.publicKey, privateCipher: secret.cipher, privateIv: secret.iv, privateTag: secret.tag }).onConflictDoNothing();
    row = (await read())!; // otro proceso pudo ganar: vale la suya
  }
  return (cachedKeys = { publicKey: row.publicKey, privateKey: decryptSecret({ cipher: row.privateCipher, iv: row.privateIv, tag: row.privateTag }) });
}

const own = (person: Person, extra?: Parameters<typeof and>[0]) => scoped(d.organizationId, person.organizationId, and(eq(d.userId, person.userId), extra));
const shown = (row: typeof d.$inferSelect): PushDevice => ({
  id: row.id, kind: row.kind, browser: row.browser, system: row.system, status: row.status, lastError: row.lastError,
  createdAt: row.createdAt.toISOString(), lastSeenAt: row.lastSeenAt.toISOString(), lastAcceptedAt: row.lastAcceptedAt?.toISOString() ?? null,
});

export async function listDevices(person: Person): Promise<PushDevice[]> {
  return (await getDb().select().from(d).where(own(person)).orderBy(d.createdAt)).map(shown);
}

export async function deviceAt(person: Person, endpoint: string): Promise<string | null> {
  const [row] = await getDb().select({ id: d.id }).from(d).where(own(person, eq(d.endpointHash, hash(endpoint)))).limit(1);
  return row?.id ?? null;
}

export async function registerDevice(person: Person, input: SubscriptionInput, userAgent: string): Promise<PushDevice | "endpoint" | "limit"> {
  if (!pushEndpointAllowed(input.endpoint)) return "endpoint";
  const endpointHash = hash(input.endpoint);
  const secret = encryptSecret(JSON.stringify({ endpoint: input.endpoint, keys: input.keys }));
  const fields = { userId: person.userId, subscriptionCipher: secret.cipher, subscriptionIv: secret.iv, subscriptionTag: secret.tag, ...describeDevice(userAgent), status: "activa" as const, lastError: null, lastSeenAt: new Date() };
  // Lo de todos los días: el mismo navegador avisa que sigue aquí. Dos sentencias
  // en una vuelta, en vez de una transacción de seis.
  if (!input.replaces) {
    const [, [again]] = await Promise.all([
      getDb().delete(d).where(and(eq(d.endpointHash, endpointHash), ne(d.userId, person.userId))),
      getDb().update(d).set(fields).where(own(person, eq(d.endpointHash, endpointHash))).returning(),
    ]);
    if (again) return shown(again);
  }
  return getDb().transaction(async (tx) => {
    // Un navegador es de quien lo está usando: si antes entró otra persona, deja de recibir ahí. Cruza negocios a propósito.
    await tx.delete(d).where(and(eq(d.endpointHash, endpointHash), ne(d.userId, person.userId)));
    if (input.replaces) await tx.delete(d).where(own(person, eq(d.endpointHash, hash(input.replaces))));
    const [known] = await tx.select({ id: d.id }).from(d).where(own(person, eq(d.endpointHash, endpointHash))).limit(1);
    if (!known) {
      const [{ total } = { total: 0 }] = await tx.select({ total: count() }).from(d).where(own(person, eq(d.status, "activa")));
      if (total >= MAX_DEVICES) return "limit";
      await tx.delete(d).where(own(person, eq(d.status, "vencida")));
    }
    const [row] = await tx.insert(d).values({ id: newId("pushDevice"), organizationId: person.organizationId, endpointHash, ...fields })
      .onConflictDoUpdate({ target: [d.organizationId, d.endpointHash], set: fields }).returning();
    return shown(row!);
  });
}

export async function removeDevice(person: Person, target: { id: string } | { endpoint: string }): Promise<boolean> {
  const rows = await getDb().delete(d).where(own(person, "id" in target ? eq(d.id, target.id) : eq(d.endpointHash, hash(target.endpoint)))).returning({ id: d.id });
  return rows.length > 0;
}

type Payload = {
  id: string | null; title: string; body: string; href: string; tag: string; badge: number;
  /** Qué vez suena la misma alarma. iPhone calla el que sustituye a otro con su misma etiqueta. */
  ring?: number;
};
/** `gone`: el navegador ya no recibe ahí y no volverá a hacerlo. */
async function pushTo(row: typeof d.$inferSelect, payload: Payload, urgent: boolean): Promise<"ok" | "gone" | string> {
  let subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  try { subscription = JSON.parse(decryptSecret({ cipher: row.subscriptionCipher, iv: row.subscriptionIv, tag: row.subscriptionTag })); } catch { return "gone"; }
  const { publicKey, privateKey } = await pushKeys();
  const base = getEnv().APP_BASE_URL;
  const request = generateRequestDetails(subscription, JSON.stringify(payload), {
    vapidDetails: { subject: base.startsWith("https://") ? base : "https://localhost", publicKey, privateKey },
    TTL: TTL_SECONDS, urgency: urgent ? "high" : "normal",
    // Un aviso más nuevo del mismo tipo reemplaza al que no alcanzó a llegar.
    topic: createHash("sha256").update(payload.tag).digest("base64url").slice(0, 32),
  });
  try {
    const response = await providerFetch("push", request.endpoint, { method: "POST", headers: request.headers as Record<string, string>, body: new Uint8Array(request.body as Buffer), redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    await response.body?.cancel();
    if (response.ok) return "ok";
    return response.status === 404 || response.status === 410 ? "gone" : `El servicio de avisos contestó ${response.status}`;
  } catch {
    return "El servicio de avisos no respondió";
  }
}

async function deliver(devices: (typeof d.$inferSelect)[], payload: Payload, urgent: boolean): Promise<{ accepted: number; problem: string | null }> {
  let accepted = 0;
  let problem: string | null = null;
  await Promise.all(devices.map(async (row) => {
    const result = await pushTo(row, payload, urgent);
    if (result === "ok") accepted++;
    else if (result !== "gone") problem = result;
    await getDb().update(d).set(result === "ok"
      ? { lastAcceptedAt: new Date(), lastError: null, ...(payload.id ? { lastNotificationId: payload.id } : {}) }
      : result === "gone" ? { status: "vencida", lastError: "El dispositivo dejó de recibir avisos" } : { lastError: result }
    ).where(scoped(d.organizationId, row.organizationId, eq(d.id, row.id)));
  }));
  return { accepted, problem };
}

export async function pushPreferences(person: Person): Promise<PushPreferences> {
  const p = schema.notificationPreference;
  const [row] = await getDb().select({ push: p.push }).from(p).where(scoped(p.organizationId, person.organizationId, eq(p.userId, person.userId))).limit(1);
  const parsed = pushPreferenceSchema.safeParse(row?.push);
  return parsed.success ? parsed.data : DEFAULT_PUSH;
}

/**
 * Entrega al celular con los mismos datos que la campana. En la pantalla
 * bloqueada cualquiera puede leer: quien lo prefiera apaga «Mostrar los datos»
 * y ahí solo dice qué pasó.
 */
export async function sendPushNotification(notification: NotificationRow): Promise<string | void> {
  if (!pushEnabled()) return "Los avisos al celular están apagados";
  const person = { organizationId: notification.organizationId, userId: notification.userId };
  const n = schema.notification;
  // Juntas viajan en una sola vuelta a la base.
  const [[current], preferences, active, [{ total } = { total: 0 }]] = await Promise.all([
    getDb().select({ readAt: n.readAt, dismissedAt: n.dismissedAt }).from(n).where(scoped(n.organizationId, person.organizationId, eq(n.id, notification.id))).limit(1),
    pushPreferences(person),
    getDb().select().from(d).where(own(person, eq(d.status, "activa"))),
    getDb().select({ total: count() }).from(n)
      .where(scoped(n.organizationId, person.organizationId, and(eq(n.userId, person.userId), isNull(n.readAt), isNull(n.dismissedAt), sql`(${n.deliveredAt} is not null or ${n.id} = ${notification.id})`, ne(n.priority, "informativa")))),
  ]);
  if (current?.readAt || current?.dismissedAt) return "Ya lo había visto en el CRM";
  const devices = active
    .filter((row) => (row.kind === "movil" ? preferences.mobile : preferences.desktop))
    // En un reintento, quien ya lo recibió no lo recibe otra vez.
    .filter((row) => row.lastNotificationId !== notification.id);
  if (devices.length === 0) return "Sin dispositivos activos";
  const { accepted, problem } = await deliver(devices, {
    id: notification.id,
    title: preferences.details ? notification.title : isEventType(notification.eventType) ? EVENTS[notification.eventType].label : "Aviso de Arveo",
    body: (preferences.details && notification.body) || (total > 1 ? `Tienes ${total} avisos sin leer.` : "Toca para ver el detalle."),
    href: notification.href?.startsWith("/") && !notification.href.startsWith("//") ? notification.href : "/notificaciones",
    // Con datos, cada cliente o insumo tiene su propio aviso; sin ellos, el último de cada tipo.
    tag: preferences.details ? `${notification.eventType}:${notification.subjectId ?? ""}` : notification.eventType, badge: total,
    ...(notification.eventType === "reminder.due" ? { ring: notification.occurrences } : {}),
    // Sin prioridad alta, un teléfono en reposo guarda el aviso hasta que despierta.
  }, notification.priority !== "informativa");
  if (problem) throw new Error(problem);
  if (accepted === 0) return "Los dispositivos dejaron de recibir avisos";
}

export async function sendTestPush(person: Person, id: string): Promise<"ok" | "not_found" | string> {
  const devices = await getDb().select().from(d).where(own(person, eq(d.id, id)));
  if (devices.length === 0) return "not_found";
  const { accepted, problem } = await deliver(devices, { id: null, title: "Avisos activados", body: "Ya llegan a este dispositivo.", href: "/notificaciones", tag: "prueba", badge: 0 }, true);
  return accepted ? "ok" : problem ?? "Este dispositivo dejó de recibir avisos. Vuelve a activarlo.";
}

/** Lo abrió desde el celular: cuenta como leído. */
export async function markPushOpened(person: Person, id: string): Promise<void> {
  const n = schema.notification;
  const now = new Date();
  const rows = await getDb().update(n).set({ pushOpenedAt: sql`coalesce(${n.pushOpenedAt}, ${now.toISOString()}::timestamp)`, readAt: sql`coalesce(${n.readAt}, ${now.toISOString()}::timestamp)` })
    .where(scoped(n.organizationId, person.organizationId, and(eq(n.id, id), eq(n.userId, person.userId)))).returning({ id: n.id });
  if (rows.length > 0) publish(person.organizationId, { type: "notification.new", data: { userId: person.userId } });
}

const STATS_DAYS = 30;
/** Dispositivos del equipo y cifras. «Aceptado» es lo que confirma Apple o Google; que haya sonado no se puede saber. */
export async function pushAdmin(organizationId: string) {
  const db = getDb();
  const [devices, channels, opened] = await Promise.all([
    db.select({ device: d, userName: schema.user.name }).from(d).innerJoin(schema.user, eq(schema.user.id, d.userId)).where(scoped(d.organizationId, organizationId)).orderBy(schema.user.name, d.createdAt),
    db.execute(sql`select v.channel, v.status, count(*)::int as total, coalesce(sum(greatest(v.attempts - 1, 0)), 0)::int as retries,
        round(percentile_cont(0.5) within group (order by extract(epoch from v.sent_at - v.created_at)))::int as seconds
      from notification_delivery v where v.organization_id = ${organizationId} and v.created_at > (now() at time zone 'UTC') - make_interval(days => ${STATS_DAYS}) group by 1, 2`),
    db.execute(sql`select count(*)::int as created, count(read_at)::int as read, count(push_opened_at)::int as opened from notification
      where organization_id = ${organizationId} and created_at > (now() at time zone 'UTC') - make_interval(days => ${STATS_DAYS})`),
  ]);
  return {
    days: STATS_DAYS,
    devices: devices.map(({ device, userName }) => ({ ...shown(device), userName })),
    channels: channels as unknown as { channel: string; status: string; total: number; retries: number; seconds: number | null }[],
    notifications: (opened as unknown as { created: number; read: number; opened: number }[])[0]!,
  };
}

export async function revokeDevice(organizationId: string, id: string): Promise<boolean> {
  return (await getDb().delete(d).where(scoped(d.organizationId, organizationId, eq(d.id, id))).returning({ id: d.id })).length > 0;
}
