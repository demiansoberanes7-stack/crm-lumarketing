import { z } from "zod";

/** Subtareas, dependencias, horas, presupuesto y entregas. Lo comparten pantalla y servidor. */
export type DeliveryStatus = "en_revision" | "correcciones" | "aceptada";
export const DELIVERY_STATUS: Record<DeliveryStatus, string> = { en_revision: "Esperando al cliente", correcciones: "Pidió cambios", aceptada: "Aceptada" };
export const SURVEY_QUESTIONS = [
  { key: "quality", label: "Calidad del trabajo" },
  { key: "timing", label: "Cumplimiento de tiempos" },
  { key: "attention", label: "Atención recibida" },
  { key: "communication", label: "Comunicación" },
  { key: "overall", label: "Satisfacción general" },
] as const;
/** Conceptos de gasto sugeridos. Se puede escribir cualquier otro: es la misma «Categoría» del balance general. */
export const EXPENSE_KINDS = ["Insumos", "Viáticos", "Membresías", "Materiales", "Mano de obra", "Servicios", "Publicidad"] as const;

export const INCOME_METHODS = ["Transferencia", "Efectivo", "Tarjeta", "Depósito"] as const;

const id = z.string().min(1).max(255);
const cents = z.number().int().min(0).max(100_000_000_000);
/** Más de un día seguido es un cronómetro olvidado, no trabajo. */
export const MAX_ENTRY_MINUTES = 24 * 60;

export const controlActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("subtask.add"), taskId: id, title: z.string().trim().min(1).max(255) }).strict(),
  z.object({ action: z.literal("subtask.set"), id, done: z.boolean() }).strict(),
  z.object({ action: z.literal("subtask.remove"), id }).strict(),
  z.object({ action: z.literal("dependency.add"), taskId: id, dependsOnId: id }).strict(),
  z.object({ action: z.literal("dependency.remove"), taskId: id, dependsOnId: id }).strict(),
  z.object({ action: z.literal("timer.start"), taskId: id.nullable() }).strict(),
  z.object({ action: z.literal("timer.stop"), note: z.string().trim().max(255).optional() }).strict(),
  z.object({ action: z.literal("time.add"), taskId: id.nullable(), minutes: z.number().int().min(1).max(MAX_ENTRY_MINUTES), date: z.string().datetime(), note: z.string().trim().max(255).optional() }).strict(),
  z.object({ action: z.literal("time.remove"), id }).strict(),
  z.object({ action: z.literal("budget.set"), amountCents: cents.nullable(), minutes: z.number().int().min(0).max(10_000_000).nullable(), hourlyCostCents: cents.nullable() }).strict(),
  z.object({ action: z.literal("expense.add"), description: z.string().trim().min(1).max(120), kind: z.string().trim().min(1).max(40), amountCents: cents.min(1), date: z.string().datetime().optional() }).strict(),
  z.object({ action: z.literal("expense.remove"), id }).strict(),
  z.object({ action: z.literal("income.add"), description: z.string().trim().min(1).max(120), method: z.enum(INCOME_METHODS), amountCents: cents.min(1), date: z.string().datetime().optional(), chargeId: id.nullable() }).strict(),
  z.object({ action: z.literal("income.remove"), id }).strict(),
  z.object({ action: z.literal("delivery.add"), title: z.string().trim().min(1).max(255), note: z.string().trim().max(2000).optional(), link: z.string().trim().max(1024).url().refine((url) => /^https?:/i.test(url), "Usa un enlace que empiece con https://").optional() }).strict(),
  z.object({ action: z.literal("share.set"), active: z.boolean() }).strict(),
  z.object({ action: z.literal("note.remove"), id }).strict(),
  z.object({ action: z.literal("delivery.respond"), id, status: z.enum(["aceptada", "correcciones"]), comment: z.string().trim().max(2000).optional() }).strict(),
]);
export type ControlAction = z.infer<typeof controlActionSchema>;

const score = z.number().int().min(1).max(5);
export const surveySchema = z.object({ quality: score, timing: score, attention: score, communication: score, overall: score, comment: z.string().trim().max(2000).optional() }).strict();
export const publicReplySchema = z.union([
  z.object({ status: z.enum(["aceptada", "correcciones"]), name: z.string().trim().min(2).max(120), comment: z.string().trim().max(2000).optional() }).strict(),
  z.object({ survey: surveySchema }).strict(),
]);

/** Nota o duda del cliente en la liga del avance. */
export const clientNoteSchema = z.object({ name: z.string().trim().min(2).max(120), body: z.string().trim().min(1).max(2000) }).strict();

export const hoursLabel = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return hours ? `${hours} h${rest ? ` ${rest} min` : ""}` : `${rest} min`;
};

/** ¿Hacer que `taskId` espere a `dependsOnId` cerraría un círculo? */
export function closesCycle(edges: { taskId: string; dependsOnId: string }[], taskId: string, dependsOnId: string): boolean {
  const pending = [dependsOnId];
  const seen = new Set<string>();
  while (pending.length) {
    const current = pending.pop()!;
    if (current === taskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of edges) if (edge.taskId === current) pending.push(edge.dependsOnId);
  }
  return false;
}

/**
 * Avance de las tareas: cada tarea pesa lo mismo; terminada vale 100 y, si no,
 * la parte de sus subtareas hechas. Es aparte del avance por etapas del proyecto.
 */
export function tasksProgress(tasks: { id: string; estado: string }[], subtasks: { taskId: string; done: boolean }[]): number {
  if (!tasks.length) return 0;
  const sum = tasks.reduce((total, task) => {
    if (task.estado === "terminado") return total + 1;
    const own = subtasks.filter((item) => item.taskId === task.id);
    return total + (own.length ? own.filter((item) => item.done).length / own.length : 0);
  }, 0);
  return Math.round((sum / tasks.length) * 100);
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();

/** «viaticos» y «Viáticos» son el mismo concepto: gana como ya estaba escrito. */
export function matchConcept(text: string, known: readonly string[]): string {
  return [...EXPENSE_KINDS, ...known].find((item) => plain(item) === plain(text)) ?? text.replace(/\s+/g, " ").trim();
}

/** Los egresos juntos por concepto, del que más ha costado al que menos. */
export function expensesByConcept<T extends { kind: string; amountCents: number }>(expenses: T[]): { concept: string; amountCents: number; items: T[] }[] {
  const groups = new Map<string, { concept: string; amountCents: number; items: T[] }>();
  for (const item of expenses) {
    const key = plain(item.kind);
    const group = groups.get(key) ?? { concept: matchConcept(item.kind, []), amountCents: 0, items: [] };
    group.amountCents += Number(item.amountCents);
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.amountCents - a.amountCents);
}

/**
 * Las cuentas del proyecto. Lo gastado y lo disponible usan solo lo que ya pasó;
 * la ganancia estimada mira al final: si se planearon más horas de las que van,
 * cuenta las planeadas, porque ese trabajo todavía se va a pagar.
 */
export function projectFinance(input: { agreedCents: number; collectedCents: number; expenseCents: number; minutes: number; budgetMinutes?: number | null; hourlyCostCents: number | null; budgetCents: number | null }) {
  const labor = (minutes: number) => Math.round((minutes / 60) * (input.hourlyCostCents ?? 0));
  const laborCents = labor(input.minutes);
  const costCents = input.expenseCents + laborCents;
  const estimatedMinutes = Math.max(input.minutes, input.budgetMinutes ?? 0);
  const estimatedLaborCents = labor(estimatedMinutes);
  const estimatedCostCents = input.expenseCents + estimatedLaborCents;
  // Lo cobrado puede pasar de lo acordado: hay ingresos sin cotización. Se toma el mayor, nunca la suma.
  const incomeCents = Math.max(input.agreedCents, input.collectedCents);
  // Sin saber cuánto se va a cobrar no hay ganancia ni pérdida que decir, solo costo.
  const profitCents = incomeCents > 0 ? incomeCents - estimatedCostCents : null;
  return {
    ...input, laborCents, costCents, incomeCents, estimatedMinutes, estimatedLaborCents, estimatedCostCents, profitCents,
    balanceCents: input.collectedCents - input.expenseCents,
    marginPercent: profitCents === null ? null : Math.round((profitCents / incomeCents) * 1000) / 10,
    availableCents: input.budgetCents === null ? null : input.budgetCents - costCents,
    /** Lo que quedaría del presupuesto al completar las horas planeadas. */
    availableAtEndCents: input.budgetCents === null ? null : input.budgetCents - estimatedCostCents,
  };
}
