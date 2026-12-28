import { z } from "zod";

export const TASK_STATES = { no_empezado: "No empezado", pendiente: "Pendiente", terminado: "Terminado" } as const;
/** Tareas cerradas sin terminarse; las hechas llevan el estado «Terminado». */
export const TASK_OUTCOMES = { concluida: "Concluida", no_realizada: "No se realizó" } as const;
export const taskStateSchema = z.enum(["no_empezado", "pendiente", "terminado"]);
export const taskFields = {
  title: z.string().trim().min(1).max(255),
  description: z.string().max(10000).nullable().optional(),
  assigneeId: z.string().min(1).max(255).nullable().optional(),
  /** Con quién es la tarea: un contacto o un proveedor, no los dos. */
  contactId: z.string().min(1).max(255).nullable().optional(),
  supplierId: z.string().min(1).max(255).nullable().optional(),
  prioridad: z.enum(["alta", "media", "baja"]).nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  startAt: z.string().datetime().nullable().optional(),
  endAt: z.string().datetime().nullable().optional(),
  stepKey: z.string().trim().min(1).max(100).nullable().optional(),
  estado: taskStateSchema.optional(),
};
const taskScheduleCheck = (value: { startAt?: string | null; endAt?: string | null }, ctx: z.RefinementCtx) => {
  if ((value.startAt && !value.endAt) || (!value.startAt && value.endAt)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endAt"], message: "Inicio y fin son obligatorios para un horario." });
  } else if (value.startAt && value.endAt && new Date(value.endAt) <= new Date(value.startAt)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endAt"], message: "El fin debe ser posterior al inicio." });
  }
};
export const createTaskSchema = z.object(taskFields).strict().superRefine(taskScheduleCheck);
export const updateTaskSchema = z.object(taskFields).partial().extend({
  archived: z.boolean().optional(),
  /** Terminar aunque falten tareas previas: solo administración. */
  ignoreBlocked: z.boolean().optional(),
}).superRefine(taskScheduleCheck).refine((v) => Object.keys(v).length > 0, "Indica al menos un cambio");

/** Productos / servicios del expediente (los que imprime el PDF). */
export const itemFields = {
  productId: z.string().trim().min(1).max(255).nullable().optional(),
  name: z.string().trim().min(1).max(255),
  description: z.string().max(2000).nullable().optional(),
  quantity: z.number().int().min(1).max(100000),
  /** Centavos, como en quote_item. */
  unitPrice: z.number().int().min(0),
  currency: z.string().trim().length(3).optional(),
};
export const createItemSchema = z.object(itemFields).strict();
export const updateItemSchema = createItemSchema.omit({ productId: true, currency: true }).partial().refine((v) => Object.keys(v).length > 0, "Indica al menos un cambio");

/** Anidar una cotización existente a un proyecto ya creado. */
export const linkQuoteSchema = z.object({ quoteId: z.string().trim().min(1).max(255) }).strict();

export const DEFAULT_PROJECT_STAGES = ["Activación", "Diagnóstico", "Calendario de Entregable", "Creación de Entregable", "Terminación de Entregable", "Reporte de Resultados", "Renovación"];
