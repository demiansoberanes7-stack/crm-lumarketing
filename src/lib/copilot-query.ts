import { z } from "zod";

/** Consultas exactas que el Copiloto puede pedir. El modelo elige; el servidor calcula. */
export const COPILOT_ENTITIES = {
  clientes: { label: "Clientes y prospectos dados de alta", source: "contacts", date: "fecha de alta", amount: false },
  cotizaciones: { label: "Cotizaciones", source: "quotes", date: "fecha de creación", amount: true },
  pagos: { label: "Pagos recibidos", source: "finances", date: "fecha del pago", amount: true },
  gastos: { label: "Gastos", source: "finances", date: "fecha del gasto", amount: true },
  por_cobrar: { label: "Saldos por cobrar", source: "finances", date: "fecha de vencimiento", amount: true },
  citas: { label: "Citas", source: "agenda", date: "fecha de la cita", amount: false },
  tareas: { label: "Tareas", source: "projects_tasks", date: "fecha límite", amount: false },
  proyectos: { label: "Proyectos", source: "projects_tasks", date: "fecha de creación", amount: false },
} as const;
export type CopilotEntity = keyof typeof COPILOT_ENTITIES;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value));
const optional = <T extends z.ZodType>(schema: T) => schema.nullish().catch(null);
export const copilotQuerySchema = z.object({
  de: z.enum(Object.keys(COPILOT_ENTITIES) as [CopilotEntity, ...CopilotEntity[]]),
  desde: optional(day),
  hasta: optional(day),
  estado: optional(z.string().trim().min(1).max(40)),
  persona: optional(z.string().trim().min(2).max(80)),
  cliente: optional(z.string().trim().min(2).max(80)),
  agrupar: optional(z.enum(["estado", "persona", "mes"])),
  detalle: optional(z.boolean()),
});
export type CopilotQuery = z.infer<typeof copilotQuerySchema>;
/** Una consulta mal formada se descarta; las demás sirven. */
export const copilotPlanSchema = z.object({ consultas: z.array(z.unknown()).max(20).catch([]) })
  .transform(({ consultas }) => consultas.flatMap((item) => { const parsed = copilotQuerySchema.safeParse(item); return parsed.success ? [parsed.data] : []; }).slice(0, 4));

/** ¿La pregunta pide cifras o listas? Evita una llamada de más en un saludo. */
export const wantsData = (question: string) =>
  /cu[aá]nt|total|suma|promedio|compar|list[ae]|cu[aá]l|qui[eé]n|mejor|peor|m[aá]s|menos|mes|semana|a[nñ]o|d[ií]a|ayer|hoy|ma[nñ]ana|trimestre|vencid|pendient|cobr|gast|pag|vend|vent|ingres|cotiza|cita|tarea|proyecto|client|prospect|\d/i.test(question);
