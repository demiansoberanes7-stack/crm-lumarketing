import { z } from "zod";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import type { BusinessContext } from "@/lib/tenant/context";
import {
  addContactNote,
  moveContactToStage,
  updateContact,
} from "@/modules/contacts/public";

/**
 * Prompt 39 — Registro de acciones del motor de automatizaciones.
 *
 * Solo operaciones declaradas, con parámetros validados por Zod y permiso
 * explícito. No hay `eval`, ni ejecución de código del workflow, ni SQL en este
 * módulo: todas las escrituras pasan por casos de uso públicos de dominio.
 * El tenant del contexto es la única fuente de autoridad; los IDs que llegan
 * en la configuración del nodo se validan como parámetros, nunca como SQL.
 */

export const AUTOMATION_ACTION_TYPES = [
  "set_status",
  "assign_owner",
  "add_note",
  "move_stage",
] as const;
export type AutomationActionType = (typeof AUTOMATION_ACTION_TYPES)[number];

export type AutomationActionResult = { ok: true; message: string } | { ok: false; message: string };

type ActionDefinition = {
  schema: z.ZodTypeAny;
  permission: Permission;
  execute: (
    ctx: BusinessContext,
    contactId: string,
    params: unknown
  ) => Promise<AutomationActionResult>;
};

const customerStatusSchema = z.enum(["activo", "pausado", "cerrado", "perdido"]);
const idSchema = z.string().trim().min(1).max(255);
const setStatusSchema = z.object({ customerStatus: customerStatusSchema }).strict();
const assignOwnerSchema = z.object({ assignedUserId: idSchema.nullable() }).strict();
const addNoteSchema = z.object({ text: z.string().trim().min(1).max(4000) }).strict();
const moveStageSchema = z.object({ stageId: idSchema }).strict();

export const AUTOMATION_ACTIONS: Readonly<Record<AutomationActionType, ActionDefinition>> = {
  set_status: {
    schema: setStatusSchema,
    permission: "contacts:write",
    execute: async (ctx, contactId, params) => {
      const { customerStatus } = ctxCheck(setStatusSchema, params);
      const result = await updateContact(ctx, { contactId, customerStatus });
      return result.ok
        ? { ok: true, message: `Estado ${customerStatus} registrado.` }
        : { ok: false, message: result.message };
    },
  },
  assign_owner: {
    schema: assignOwnerSchema,
    permission: "contacts:write",
    execute: async (ctx, contactId, params) => {
      const { assignedUserId } = ctxCheck(assignOwnerSchema, params);
      const result = await updateContact(ctx, { contactId, assignedUserId });
      return result.ok
        ? { ok: true, message: assignedUserId ? "Responsable asignado." : "Responsable retirado." }
        : { ok: false, message: result.message };
    },
  },
  add_note: {
    schema: addNoteSchema,
    permission: "contacts:write",
    execute: async (ctx, contactId, params) => {
      const { text } = ctxCheck(addNoteSchema, params);
      const result = await addContactNote(ctx, { contactId, body: text });
      return result.ok
        ? { ok: true, message: "Nota registrada." }
        : { ok: false, message: result.message };
    },
  },
  move_stage: {
    schema: moveStageSchema,
    permission: "contacts:write",
    execute: async (ctx, contactId, params) => {
      const { stageId } = ctxCheck(moveStageSchema, params);
      // El caso de uso resuelve el lead principal por pipeline y delega la
      // escritura a la puerta única de etapas; nunca se construye SQL aquí.
      for (const pipeline of ["prospectos", "clientes"] as const) {
        const result = await moveContactToStage(ctx, contactId, pipeline, stageId);
        if (result.ok) return { ok: true, message: "Etapa actualizada." };
        if (result.code !== "no_primary_opportunity") return { ok: false, message: result.message };
      }
      return { ok: false, message: "El contacto no tiene una oportunidad principal." };
    },
  },
};

function ctxCheck<T extends z.ZodTypeAny>(schema: T, params: unknown): z.infer<T> {
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    throw new Error(`Parámetros inválidos: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  }
  return parsed.data;
}

/**
 * Contexto de ejecución de una automatización. El rol es explícito: una
 * automatización corre con la autoridad del tenant que la configuró, nunca con
 * privilegios globales. `member` con permiso restringido a asignados se
 * rechaza porque la automatización no puede probar esa condición por nodo.
 */
export function automationContext(input: {
  organizationId: string;
  actorUserId?: string | null;
  actorRole?: string | null;
}): BusinessContext {
  const role = input.actorRole && ["owner", "admin", "member"].includes(input.actorRole)
    ? input.actorRole
    : "member";
  return {
    organizationId: input.organizationId,
    userId: input.actorUserId ?? "",
    role,
    membership: { organizationId: input.organizationId, role },
    can: (permission, scope) => role !== "member" && hasPermission(role, permission, scope),
  };
}

/** Ejecuta una acción registrada. Ninguna otra forma de actuar está permitida. */
export async function runAutomationAction(input: {
  type: AutomationActionType;
  ctx: BusinessContext;
  contactId: string;
  params: unknown;
}): Promise<AutomationActionResult> {
  const action = AUTOMATION_ACTIONS[input.type];
  if (!action) return { ok: false, message: "Acción no registrada." };
  if (!input.ctx.userId) return { ok: false, message: "La automatización no tiene un actor autorizado." };
  if (!input.ctx.can(action.permission)) {
    return { ok: false, message: `Permiso no concedido: ${action.permission}` };
  }
  try {
    return await action.execute(input.ctx, input.contactId, input.params);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Falló la acción." };
  }
}
