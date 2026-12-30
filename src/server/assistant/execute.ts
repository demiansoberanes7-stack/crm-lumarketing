import { and, count, eq, gt, gte, inArray, ne, type SQL } from "drizzle-orm";
import { capability, isCapability, offMessage, PROPOSAL_HOURS, type CapabilityKey, type Level, type Proposal, type ProposalStatus } from "@/lib/assistant/capabilities";
import { hasPermission } from "@/lib/auth/permissions";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { SendError } from "@/server/inbox/send";
import { recordAudit } from "@/server/audit/record";
import { ACTIONS, isAction, type ActionArgs, type ActionName, type ActionResult, type Actor, type Prepared } from "./actions";
import { assistantOn, getLevels } from "./settings";

/**
 * La única puerta por la que la IA de apoyo cambia algo. El orden importa y no se
 * salta: función encendida, permiso de la persona, datos válidos, límite del día,
 * permiso explícito si hace falta, ejecutar una sola vez y dejar constancia.
 */
const t = schema.assistantAction;
type Row = typeof t.$inferSelect;
export type Outcome = { response: string; action?: string; proposal?: Proposal };

type AnyDefinition = { args: { safeParse: (value: unknown) => { success: true; data: unknown } | { success: false } }; capability: (actor: Actor, args: never) => Promise<CapabilityKey> | CapabilityKey; prepare: (actor: Actor, args: never) => Promise<Prepared> | Prepared };
const definitionOf = (name: ActionName) => ACTIONS[name] as unknown as AnyDefinition;

type Gate = { ok: true; key: CapabilityKey; level: Exclude<Level, "apagada">; args: unknown; run: Exclude<Prepared, string> } | { ok: false; text: string };

async function gate(actor: Actor, name: ActionName, rawArgs: unknown, /** La que se está ejecutando no cuenta contra su propio límite. */ currentId = ""): Promise<Gate> {
  const definition = definitionOf(name);
  const parsed = definition.args.safeParse(rawArgs);
  if (!parsed.success) return { ok: false, text: "Me faltaron datos para hacerlo. No hice ningún cambio." };
  const key = await definition.capability(actor, parsed.data as never);
  const level = (await getLevels(actor.organizationId))[key];
  if (level === "apagada") return { ok: false, text: offMessage(key) };
  const { permission, dailyLimit } = capability(key);
  // `assigned`: que el registro sea suyo lo comprueba `prepare`.
  if (permission && !hasPermission(actor.role, permission, { assigned: true })) return { ok: false, text: "Tu cuenta no tiene permiso para hacer eso. No hice ningún cambio." };
  if (dailyLimit && assistantOn()) {
    const [today] = await getDb().select({ total: count() }).from(t).where(scoped(t.organizationId, actor.organizationId,
      eq(t.capability, key), ne(t.id, currentId), inArray(t.status, ["hecha", "ejecutando"]), gte(t.updatedAt, new Date(Date.now() - 86_400_000))));
    if ((today?.total ?? 0) >= dailyLimit) return { ok: false, text: `La IA llegó a su límite de ${dailyLimit} en 24 horas para «${capability(key).label}». Hazlo desde su pantalla. No hice ningún cambio.` };
  }
  const prepared = await definition.prepare(actor, parsed.data as never);
  if (typeof prepared === "string") return { ok: false, text: prepared };
  return { ok: true, key, level, args: parsed.data, run: prepared };
}

/** Un fallo del servicio se cuenta tal cual; jamás se responde «listo». */
async function attempt(name: ActionName, run: Exclude<Prepared, string>): Promise<ActionResult> {
  try {
    return await run();
  } catch (error) {
    console.error(`[asistente] ${name} falló:`, error instanceof Error ? error.message : typeof error);
    return { ok: false, text: error instanceof SendError ? `No se envió: ${error.message}` : "No pude completarlo. Revisa en su pantalla si quedó algo a medias antes de repetirlo." };
  }
}

async function audit(actor: Actor, key: CapabilityKey, summary: string): Promise<void> {
  await recordAudit({
    organizationId: actor.organizationId, actorUserId: actor.userId, actorRole: actor.role, module: "Copiloto",
    action: key === "mensajes" || key === "cotizaciones" ? "enviar" : key === "contactos" || key === "tareas" ? "crear" : "cambiar",
    recordLabel: capability(key).label, detail: `Con la IA de Inicio: ${summary}`,
  });
}

export async function requestAction<Name extends ActionName>(actor: Actor, name: Name, args: ActionArgs<Name>, /** Lo que se le enseña a la persona antes de aceptar. */ summary: string): Promise<Outcome> {
  const checked = await gate(actor, name, args);
  if (!checked.ok) return { response: checked.text };

  if (!assistantOn()) {
    const result = await attempt(name, checked.run);
    return { response: result.text, action: result.ref };
  }

  const now = new Date();
  const row = {
    id: newId("assistantAction"), organizationId: actor.organizationId, userId: actor.userId, capability: checked.key, action: name,
    args: checked.args, summary: summary.slice(0, 2500), createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + PROPOSAL_HOURS * 3_600_000),
  };
  if (checked.level === "propone") {
    await getDb().insert(t).values({ ...row, status: "propuesta" });
    // Así queda en el historial que lee la IA: pedido, no hecho.
    return { response: `Falta tu permiso para esto:\n${summary}`, proposal: { id: row.id, label: capability(checked.key).label, summary, status: "propuesta", result: null } };
  }
  await getDb().insert(t).values({ ...row, status: "ejecutando" });
  const result = await finish(actor, row.id, checked.key, summary, await attempt(name, checked.run));
  return { response: result.text, action: result.ref };
}

async function finish(actor: Actor, actionId: string, key: CapabilityKey, summary: string, result: ActionResult): Promise<ActionResult> {
  await getDb().update(t).set({ status: result.ok ? "hecha" : "fallida", result: result.text.slice(0, 1000), resultRef: result.ref ?? null, updatedAt: new Date() })
    .where(scoped(t.organizationId, actor.organizationId, eq(t.id, actionId)));
  if (result.ok) await audit(actor, key, summary);
  return result;
}

/** Más que cualquier envío: si sigue «ejecutando», el servidor se reinició a la mitad. */
const STUCK_MS = 10 * 60_000;

export function toProposal(row: Pick<Row, "id" | "capability" | "summary" | "status" | "result" | "expiresAt" | "updatedAt">, now = new Date()): Proposal {
  const base = { id: row.id, label: isCapability(row.capability) ? capability(row.capability).label : "Acción", summary: row.summary };
  if (row.status === "propuesta" && row.expiresAt <= now) return { ...base, status: "vencida", result: null };
  if (row.status === "ejecutando" && now.getTime() - row.updatedAt.getTime() > STUCK_MS) {
    return { ...base, status: "fallida", result: "Se interrumpió. Revisa en su pantalla si se hizo antes de repetirlo." };
  }
  return { ...base, status: row.status as ProposalStatus, result: row.result };
}

const own = (actor: Actor, actionId: string) => and(eq(t.id, actionId), eq(t.userId, actor.userId))!;

async function read(actor: Actor, actionId: string): Promise<Row | null> {
  const [row] = await getDb().select().from(t).where(scoped(t.organizationId, actor.organizationId, own(actor, actionId))).limit(1);
  return row ?? null;
}

/**
 * La persona aceptó o descartó. Solo quien lo pidió puede hacerlo. El cambio de
 * estado es atómico: dos toques, o dos pestañas, ejecutan una sola vez.
 */
export async function decide(actor: Actor, actionId: string, decision: "hacer" | "descartar"): Promise<Proposal | null> {
  const now = new Date();
  const pending = (extra?: SQL) => scoped(t.organizationId, actor.organizationId, own(actor, actionId), eq(t.status, "propuesta"), extra);
  if (decision === "descartar") {
    await getDb().update(t).set({ status: "descartada", updatedAt: now }).where(pending());
  } else {
    const [claimed] = await getDb().update(t).set({ status: "ejecutando", updatedAt: now }).where(pending(gt(t.expiresAt, now))).returning();
    if (claimed) {
      // Se vuelve a comprobar todo: pudo cambiar un permiso, un nivel o el cliente.
      const checked: Gate = isAction(claimed.action) ? await gate(actor, claimed.action, claimed.args, claimed.id) : { ok: false, text: "Esa acción ya no existe." };
      const result = checked.ok ? await attempt(claimed.action as ActionName, checked.run) : { ok: false, text: checked.text };
      await finish(actor, claimed.id, claimed.capability as CapabilityKey, claimed.summary, result);
    }
  }
  const row = await read(actor, actionId);
  return row ? toProposal(row) : null;
}

/** Une la tarjeta a su mensaje para volver a verla al abrir la conversación. */
export async function attachToMessage(actor: Actor, actionId: string, messageId: string): Promise<void> {
  await getDb().update(t).set({ messageId }).where(scoped(t.organizationId, actor.organizationId, own(actor, actionId)));
}

export async function proposalsOf(actor: Actor, messageIds: string[]): Promise<Map<string, Proposal>> {
  if (!assistantOn() || messageIds.length === 0) return new Map();
  const rows = await getDb().select().from(t).where(scoped(t.organizationId, actor.organizationId, eq(t.userId, actor.userId), inArray(t.messageId, messageIds)));
  return new Map(rows.map((row) => [row.messageId!, toProposal(row)]));
}
