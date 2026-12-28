import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { dayIsoInTz, timeInTz } from "@/lib/time/slots";

/**
 * 015 — Memoria de lo ofrecido a una conversación (requisito INNEGOCIABLE).
 *
 * Sin fila aquí no hay reserva: es lo que impide que un modelo alucine un
 * horario que nunca se le ofreció al cliente. La oferta se reemplaza completa
 * en cada ronda (la vigente es siempre la última) y se limpia al reservar.
 */

export type OfferedSlot = { startUtc: string; label: string };

/** Reemplaza TODA la oferta de la conversación, en una transacción. */
export async function replaceOffers(
  organizationId: string,
  conversationId: string,
  slots: OfferedSlot[]
): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx
      .delete(schema.offeredSlot)
      .where(
        scoped(
          schema.offeredSlot.organizationId,
          organizationId,
          eq(schema.offeredSlot.conversationId, conversationId)
        )
      );
    if (slots.length === 0) return;
    await tx.insert(schema.offeredSlot).values(
      slots.map((s) => ({
        id: newId("offeredSlot"),
        organizationId,
        conversationId,
        startUtc: new Date(s.startUtc),
        label: s.label,
      }))
    );
  });
}

export async function getOffers(
  organizationId: string,
  conversationId: string
): Promise<OfferedSlot[]> {
  const db = getDb();
  const rows = await db
    .select({
      startUtc: schema.offeredSlot.startUtc,
      label: schema.offeredSlot.label,
    })
    .from(schema.offeredSlot)
    .where(
      scoped(
        schema.offeredSlot.organizationId,
        organizationId,
        eq(schema.offeredSlot.conversationId, conversationId)
      )
    )
    .orderBy(asc(schema.offeredSlot.startUtc));

  return rows.map((r) => ({
    startUtc: r.startUtc.toISOString(),
    label: r.label,
  }));
}

export async function clearOffers(
  organizationId: string,
  conversationId: string
): Promise<void> {
  const db = getDb();
  await db
    .delete(schema.offeredSlot)
    .where(
      scoped(
        schema.offeredSlot.organizationId,
        organizationId,
        eq(schema.offeredSlot.conversationId, conversationId)
      )
    );
}

/**
 * ¿El instante pedido está entre los ofrecidos? Comparación por **epoch
 * exacto**: nada de tolerancias ni de comparar texto. Un ISO con otro offset
 * pero el mismo instante SÍ vale; un minuto de diferencia NO.
 *
 * La tolerancia sería la puerta por donde entra la alucinación: un modelo
 * inventa "el martes a las 10" con facilidad, y comparar exacto convierte eso
 * en un rechazo con la lista de lo que sí se ofreció.
 */
export function findOffered(
  offers: OfferedSlot[],
  whenISO: string
): OfferedSlot | null {
  const target = Date.parse(whenISO);
  if (Number.isNaN(target)) return null;
  return offers.find((o) => Date.parse(o.startUtc) === target) ?? null;
}

/** Igualdad de instante, expuesta para tests. */
export function sameInstant(a: string, b: string): boolean {
  const x = Date.parse(a);
  const y = Date.parse(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && x === y;
}

/**
 * Encabezado del bloque de huecos que ve el modelo.
 *
 * Es una constante y no una cadena suelta porque hay DOS lados que dependen de
 * ella: quien la escribe (el turno del agente) y quien la lee (el mock de IA
 * del self-test). Con dos copias, el día que cambie la frase el guion pasaría
 * a verde sin ejercitar nada.
 */
export const CABECERA_HUECOS =
  "Horarios ya ofrecidos en esta conversación, por día. Con book_slot solo " +
  "puedes reservar uno de estos, con su fecha y su hora tal cual:";

/**
 * Los huecos vigentes, en la forma en que el modelo puede usarlos: la misma
 * fecha y la misma hora que tiene que devolver en `book_slot`. El instante UTC
 * lo calcula el motor (issue #50: al modelo no se le puede pedir que lo adivine).
 *
 * Devuelve `null` sin oferta vigente, para que el modelo siga obligado a
 * ofrecer antes de reservar.
 */
export function mapaDeHuecosParaModelo(
  ofertas: OfferedSlot[],
  timezone: string,
  now = new Date()
): string | null {
  const days = new Map<string, string[]>();
  for (const { startUtc } of ofertas) {
    const at = new Date(startUtc);
    if (at <= now) continue;
    const day = dayIsoInTz(at, timezone);
    days.set(day, [...(days.get(day) ?? []), timeInTz(startUtc, timezone)]);
  }
  if (days.size === 0) return null;
  return [
    CABECERA_HUECOS,
    ...[...days].map(([day, times]) => `- ${day}: ${times.join(", ")}`),
  ].join("\n");
}
