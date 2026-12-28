import { and, eq, inArray, lte, notInArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { publish } from "@/server/events/bus";
import { sendNotificationEmail } from "./email";
import { eventBackoff, MAX_ATTEMPTS } from "./engine";
import { sendPushNotification } from "./push";
import { stillAllowed } from "./recipients";
import { loadSubject } from "./subjects";

type NotificationRow = typeof schema.notification.$inferSelect;

/** Un canal de entrega: la campana del CRM, los correos que eligió administración o el celular de la persona. */
export interface DeliveryProvider {
  /** Un texto = no se envió a propósito y por qué. */
  send(notification: NotificationRow, now: Date): Promise<string | void>;
}

const crm: DeliveryProvider = {
  async send(notification, now) {
    await getDb().update(schema.notification).set({ deliveredAt: now, updatedAt: now }).where(eq(schema.notification.id, notification.id));
    publish(notification.organizationId, { type: "notification.new", data: { userId: notification.userId } });
  },
};
const email: DeliveryProvider = { send: sendNotificationEmail };
const push: DeliveryProvider = { send: sendPushNotification };
const PROVIDERS: Record<string, DeliveryProvider> = { crm, email, push };
/** Cada canal tiene su fila: un correo lento no retrasa la campana ni el celular. En «resto» van el correo y lo que ya no tenga proveedor. */
export const LANES = ["crm", "push", "resto"] as const;

const LEASE_MS = 2 * 60_000;
const BATCH = 50;
const TOGETHER = 3;
const OPEN = ["PENDING", "RETRYING", "PROCESSING"] as const;

export async function deliverOnce(lane: (typeof LANES)[number], now = new Date(), providers = PROVIDERS): Promise<number> {
  const db = getDb();
  const { notificationDelivery: delivery, notification } = schema;
  // PROCESSING vencido = el proceso que lo tenía murió: se retoma.
  const claimed = await db.update(delivery)
    .set({ status: "PROCESSING", nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
    .where(inArray(delivery.id, db.select({ id: delivery.id }).from(delivery)
      .where(and(lane === "resto" ? notInArray(delivery.channel, ["crm", "push"]) : eq(delivery.channel, lane), inArray(delivery.status, [...OPEN]), lte(delivery.nextAttemptAt, now)))
      .orderBy(delivery.nextAttemptAt).limit(BATCH).for("update", { skipLocked: true })))
    .returning();
  if (claimed.length === 0) return 0;
  const rows = await db.select().from(notification).where(inArray(notification.id, claimed.map((row) => row.notificationId)));

  const deliverRow = async (row: (typeof claimed)[number]): Promise<void> => {
    const target = rows.find((item) => item.id === row.notificationId);
    const attempts = row.attempts + 1;
    const finish = (set: Partial<typeof delivery.$inferInsert>) => db.update(delivery).set({ attempts, ...set })
      .where(and(eq(delivery.id, row.id), eq(delivery.status, "PROCESSING")));
    try {
      if (!target) return; // se borró con su contacto o su persona
      const subject = await loadSubject(db, target.organizationId, target.subjectType, target.subjectId);
      if (!subject || !(await stillAllowed(target.organizationId, target.scope, target.userId, subject))) {
        await finish({ status: "CANCELLED", lastError: subject ? "La persona ya no tiene acceso a este registro" : "El registro ya no está disponible" });
        return;
      }
      const provider = providers[row.channel];
      if (!provider) throw new Error(`Canal sin proveedor: ${row.channel}`);
      const skipped = await provider.send(target, now);
      if (skipped) {
        await finish({ status: "CANCELLED", lastError: skipped.slice(0, 500) });
        return;
      }
      await finish({ status: "SENT", sentAt: now, lastError: null });
    } catch (error) {
      const failed = attempts >= MAX_ATTEMPTS;
      await finish({
        status: failed ? "FAILED" : "RETRYING",
        nextAttemptAt: new Date(now.getTime() + eventBackoff(attempts)),
        lastError: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      });
    }
  };
  // De tres en tres: la última persona no espera a todas, y quedan conexiones para las pantallas.
  for (let start = 0; start < claimed.length; start += TOGETHER) await Promise.all(claimed.slice(start, start + TOGETHER).map(deliverRow));
  return claimed.length;
}
