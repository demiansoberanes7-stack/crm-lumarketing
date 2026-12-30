import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import type { CapabilityKey } from "@/lib/assistant/capabilities";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canAccess } from "@/server/auth/advisor-scope";
import { sendProductToConversation } from "@/server/catalog/send";
import { addContactNote, createContact, updateContact } from "@/server/contacts";
import { SendError, sendText } from "@/server/inbox/send";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { listVisiblePipelines } from "@/server/pipelines";
import { createStandaloneTask } from "@/server/projects/tasks";
import { createQuote, sendQuote } from "@/server/quotes/service";

/**
 * Lo que la IA de apoyo sabe hacer. Cada acción recibe ids ya resueltos.
 * `prepare` solo lee: comprueba que todo exista y sea de quien lo pide, y devuelve
 * lo que falta por hacer, que llama al mismo servicio que usan las pantallas. Así
 * no se pide permiso para algo imposible. La única puerta es `execute.ts`.
 */
export type Actor = Pick<SessionContext, "organizationId" | "userId" | "role">;
export type ActionResult = { ok: boolean; text: string; ref?: string };
/** Texto: por qué no se puede. Función: hacerlo. */
export type Prepared = string | (() => Promise<ActionResult>);

type Definition<Args> = {
  args: z.ZodType<Args>;
  /** Puede depender de los datos: ganar no es lo mismo que avanzar una etapa. */
  capability: (actor: Actor, args: Args) => Promise<CapabilityKey> | CapabilityKey;
  prepare: (actor: Actor, args: Args) => Promise<Prepared> | Prepared;
};
const define = <Args>(definition: Definition<Args>) => definition;

const id = z.string().min(1).max(255);
const fail = (text: string): ActionResult => ({ ok: false, text });
const GONE = "Ese cliente ya no existe o ya no está a tu cargo.";

async function contactName(actor: Actor, contactId: string): Promise<string | null> {
  if (!(await canAccess(actor, "contact", contactId))) return null;
  const c = schema.contact;
  const [row] = await getDb().select({ name: c.name, archivedAt: c.archivedAt }).from(c).where(scoped(c.organizationId, actor.organizationId, eq(c.id, contactId))).limit(1);
  return row && !row.archivedAt ? row.name : null;
}

async function conversationOf(organizationId: string, contactId: string) {
  const c = schema.conversation;
  const [row] = await getDb().select({ id: c.id, channel: c.channel }).from(c)
    .where(scoped(c.organizationId, organizationId, eq(c.contactId, contactId), eq(c.isTest, false)))
    .orderBy(desc(c.lastInboundAt)).limit(1);
  return row ?? null;
}

async function productOf(actor: Actor, productId: string) {
  if (!(await canAccess(actor, "visibleProduct", productId))) return null;
  const p = schema.catalogProduct;
  const [row] = await getDb().select({ id: p.id, name: p.name, price: p.price, description: p.shortDescription }).from(p)
    .where(scoped(p.organizationId, actor.organizationId, eq(p.id, productId))).limit(1);
  return row ?? null;
}

async function stageOf(actor: Actor, stageId: string) {
  const s = schema.pipelineStage;
  const [row] = await getDb().select({ id: s.id, name: s.name, kind: s.kind, pipeline: s.pipeline }).from(s)
    .where(scoped(s.organizationId, actor.organizationId, eq(s.id, stageId))).limit(1);
  if (!row) return null;
  const visible = await listVisiblePipelines(actor.organizationId, actor.userId, actor.role);
  return visible.some((pipeline) => pipeline.key === row.pipeline) ? row : null;
}

const QUOTE_CHANNELS = ["whatsapp", "instagram", "messenger"] as const;

export const ACTIONS = {
  crear_contacto: define({
    args: z.object({ nombre: z.string().min(1).max(120), telefono: z.string().max(40).optional() }),
    capability: () => "contactos",
    prepare: (actor, args) => async () => {
      const created = await createContact({
        organizationId: actor.organizationId, actorUserId: actor.userId, name: args.nombre, phone: args.telefono ?? "", countsForPlan: true,
        // Igual que en Clientes: lo que crea un asesor queda a su cargo.
        assignedUserId: canManageTeam(actor.role) ? undefined : actor.userId,
      });
      return created.ok
        ? { ok: true, text: `Contacto ${created.contact.name} creado.`, ref: `contact:${created.contact.id}` }
        : fail(`No pude crear el contacto: ${created.message}`);
    },
  }),
  crear_tarea: define({
    args: z.object({ titulo: z.string().min(1).max(160), detalle: z.string().max(160) }),
    capability: () => "tareas",
    prepare: (actor, args) => async () => {
      const taskId = await createStandaloneTask(actor.organizationId, { title: args.titulo, description: args.detalle, assigneeId: actor.userId });
      return { ok: true, text: `Tarea "${args.titulo}" creada.`, ref: `task:${taskId}` };
    },
  }),
  agregar_nota: define({
    args: z.object({ contactId: id, nota: z.string().min(1).max(1000) }),
    capability: () => "notas_ficha",
    prepare: async (actor, args) => {
      const name = await contactName(actor, args.contactId);
      if (!name) return GONE;
      return async () => {
        const saved = await addContactNote({ organizationId: actor.organizationId, actorUserId: actor.userId, contactId: args.contactId, body: args.nota });
        return saved.ok ? { ok: true, text: `Nota agregada a ${name}.`, ref: `note:${saved.noteId}` } : fail(`No pude agregar la nota: ${saved.message}`);
      };
    },
  }),
  cambiar_estatus: define({
    args: z.object({ contactId: id, estatus: z.enum(["activo", "pausado", "cerrado", "perdido"]) }),
    capability: () => "notas_ficha",
    prepare: async (actor, args) => {
      const name = await contactName(actor, args.contactId);
      if (!name) return GONE;
      return async () => {
        const updated = await updateContact({ organizationId: actor.organizationId, actorUserId: actor.userId, contactId: args.contactId, customerStatus: args.estatus });
        return updated.ok ? { ok: true, text: `${name} quedó como ${args.estatus}.`, ref: `contact:${args.contactId}` } : fail(`No pude actualizar el estatus: ${updated.message}`);
      };
    },
  }),
  mover_etapa: define({
    args: z.object({ contactId: id, stageId: id }),
    // Ganar o perder se decide por el tipo de la etapa, nunca por su nombre.
    capability: async (actor, args) => {
      const kind = (await stageOf(actor, args.stageId))?.kind;
      return kind === "won" || kind === "lost" ? "cerrar_oportunidad" : "mover_etapa";
    },
    prepare: async (actor, args) => {
      const [name, stage] = await Promise.all([contactName(actor, args.contactId), stageOf(actor, args.stageId)]);
      if (!name) return GONE;
      if (!stage) return "Esa etapa ya no existe o no tienes acceso a su tablero.";
      if (stage.kind === "lost") return `Para pasar a ${name} a ${stage.name} hace falta el motivo. Muévelo desde el Pipeline.`;
      const l = schema.lead;
      const [lead] = await getDb().select({ id: l.id }).from(l)
        .where(scoped(l.organizationId, actor.organizationId, and(eq(l.contactId, args.contactId), eq(l.isPrimary, true)))).limit(1);
      if (!lead) return `${name} no tiene un lead activo en el pipeline.`;
      return async () => {
        const moved = await moveLeadToStage({ organizationId: actor.organizationId, leadId: lead.id, toStageId: stage.id, actorUserId: actor.userId, source: "sistema" });
        if (moved.ok) return { ok: true, text: `${name} se movió a ${stage.name}.`, ref: `lead:${lead.id}` };
        return fail(moved.reason === "custom_pipeline_conflict"
          ? `${name} ya está en otro tablero propio. Muévelo desde el Pipeline.`
          : `No se pudo mover a ${name}: su oportunidad está archivada o la etapa cambió.`);
      };
    },
  }),
  enviar_mensaje: define({
    args: z.object({ contactId: id, mensaje: z.string().min(1).max(2000) }),
    capability: () => "mensajes",
    prepare: async (actor, args) => {
      const name = await contactName(actor, args.contactId);
      if (!name) return GONE;
      const conversation = await conversationOf(actor.organizationId, args.contactId);
      if (!conversation) return `${name} no tiene conversación en la Bandeja.`;
      return async () => {
        // La persona lo escribió o lo aprobó: por eso puede usar la etiqueta de agente humano.
        const sent = await sendText({ organizationId: actor.organizationId, conversationId: conversation.id, text: args.mensaje, humanAgentTagAllowed: true });
        return { ok: true, text: `Mensaje enviado a ${name}.`, ref: `message:${sent.messageId}` };
      };
    },
  }),
  enviar_ficha: define({
    args: z.object({ contactId: id, productId: id }),
    capability: () => "mensajes",
    prepare: async (actor, args) => {
      const [name, product] = await Promise.all([contactName(actor, args.contactId), productOf(actor, args.productId)]);
      if (!name) return GONE;
      if (!product) return "Ese producto ya no está en tu inventario.";
      const conversation = await conversationOf(actor.organizationId, args.contactId);
      if (!conversation) return `${name} no tiene conversación en la Bandeja.`;
      return async () => {
        const sent = await sendProductToConversation(actor.organizationId, product.id, conversation.id);
        return { ok: true, text: sent.warning ?? `Ficha de ${product.name} enviada a ${name}.`, ref: `message:${sent.messageId ?? ""}` };
      };
    },
  }),
  crear_cotizacion: define({
    args: z.object({ contactId: id, productId: id, cantidad: z.number().int().min(1).max(100), /** El que se le enseñó a la persona. */ precio: z.number().int() }),
    capability: () => "cotizaciones",
    prepare: async (actor, args) => {
      const [name, product] = await Promise.all([contactName(actor, args.contactId), productOf(actor, args.productId)]);
      if (!name) return GONE;
      if (!product) return "Ese producto ya no está en tu inventario.";
      if (product.price !== args.precio) return `El precio de ${product.name} cambió. Pide la cotización otra vez.`;
      return async () => {
        const quoteId = await createQuote(actor.organizationId, {
          contactId: args.contactId,
          items: [{ productId: product.id, name: product.name, description: product.description ?? undefined, quantity: args.cantidad, unitPrice: product.price }],
        }, actor.userId);
        const ref = `quote:${quoteId}`;
        const conversation = await conversationOf(actor.organizationId, args.contactId);
        const channel = QUOTE_CHANNELS.find((item) => item === conversation?.channel);
        if (!conversation || !channel) return { ok: true, text: `Cotización de ${product.name} creada.`, ref };
        try {
          await sendQuote(actor.organizationId, quoteId, { channel, conversationId: conversation.id });
          return { ok: true, text: `Cotización de ${product.name} creada y enviada a ${name}.`, ref };
        } catch (error) {
          console.error("[asistente] cotización sin enviar:", error instanceof Error ? error.message : typeof error);
          const reason = error instanceof SendError ? `: ${error.message}` : "";
          return { ok: true, text: `Cotización de ${product.name} creada, pero no se pudo enviar al chat${reason}. Envíala desde Cotizaciones.`, ref };
        }
      };
    },
  }),
};
export type ActionName = keyof typeof ACTIONS;
export type ActionArgs<Name extends ActionName> = z.infer<(typeof ACTIONS)[Name]["args"]>;
export const isAction = (value: string): value is ActionName => Object.hasOwn(ACTIONS, value);
