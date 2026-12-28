import { z } from "zod";
import { addMonthsIso } from "@/lib/debt-dates";
import { addDaysISO, dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";

/**
 * Cuándo toca un recordatorio. Vive en `lib/` para que el formulario enseñe el
 * mismo próximo aviso que después calcula el servidor.
 */
export const REMINDER_REPEATS = ["once", "hours", "days", "weeks", "months"] as const;
export type ReminderRepeat = (typeof REMINDER_REPEATS)[number];

/** `max`: hasta cuánto se puede espaciar. 24 horas ya son «cada día». */
export const REPEAT_OPTIONS: Record<ReminderRepeat, { label: string; one: string; many: string; max: number }> = {
  once: { label: "Una sola vez", one: "", many: "", max: 1 },
  hours: { label: "Por horas", one: "hora", many: "horas", max: 23 },
  days: { label: "Por días", one: "día", many: "días", max: 365 },
  weeks: { label: "Por semanas", one: "semana", many: "semanas", max: 52 },
  months: { label: "Por meses", one: "mes", many: "meses", max: 60 },
};

/** Todo en hora de pared del negocio. */
export type ReminderPlan = {
  repeat: ReminderRepeat;
  every: number;
  /** `YYYY-MM-DD`; en «por meses» también fija el día del mes. */
  startsOn: string;
  /** `HH:MM` */
  atTime: string;
  /** Solo por horas: última hora del día en que puede avisar. Vacío = día y noche. */
  untilTime: string | null;
};

const HOUR_MS = 3_600_000;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const timeOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** La vez número `index`, siempre contada desde la primera: así el 31 vuelve al 31 después de febrero. */
function occurrence(plan: ReminderPlan, index: number, timeZone: string): Date {
  let day = plan.startsOn;
  let time = plan.atTime;
  if (plan.repeat === "months") day = addMonthsIso(plan.startsOn, index * plan.every);
  else if (plan.repeat === "days" || plan.repeat === "weeks") day = addDaysISO(plan.startsOn, index * plan.every * (plan.repeat === "weeks" ? 7 : 1));
  else if (plan.repeat === "hours" && plan.untilTime) {
    // Con horario, cada día empieza otra vez a la hora de inicio.
    const from = minutesOf(plan.atTime);
    const perDay = Math.floor((minutesOf(plan.untilTime) - from) / (plan.every * 60)) + 1;
    day = addDaysISO(plan.startsOn, Math.floor(index / perDay));
    time = timeOf(from + (index % perDay) * plan.every * 60);
  } else if (plan.repeat === "hours") {
    const wall = new Date(Date.parse(`${plan.startsOn}T${plan.atTime}:00Z`) + index * plan.every * HOUR_MS).toISOString();
    day = wall.slice(0, 10);
    time = wall.slice(11, 16);
  }
  return zonedWallClockToUtc(day, time, timeZone)!;
}

/** Última vez que ya tocó y primera que sigue. Lo que se perdió entre medio no se acumula. */
export function around(plan: ReminderPlan, timeZone: string, now: Date): { last: Date | null; next: Date | null } {
  const first = occurrence(plan, 0, timeZone);
  if (first > now) return { last: null, next: first };
  if (plan.repeat === "once") return { last: first, next: null };
  let low = 0;
  let high = 1;
  while (occurrence(plan, high, timeZone) <= now) { low = high; high *= 2; }
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (occurrence(plan, middle, timeZone) <= now) low = middle; else high = middle;
  }
  return { last: occurrence(plan, low, timeZone), next: occurrence(plan, high, timeZone) };
}

/** «Cada 2 horas, de 09:00 a 18:00». */
export function describePlan(plan: ReminderPlan): string {
  if (plan.repeat === "once") return "Una sola vez";
  const { one, many } = REPEAT_OPTIONS[plan.repeat];
  const text = plan.every === 1 ? `Cada ${one}` : `Cada ${plan.every} ${many}`;
  if (plan.repeat === "hours") return plan.untilTime ? `${text}, de ${plan.atTime} a ${plan.untilTime}` : `${text}, día y noche`;
  if (plan.repeat !== "months") return text;
  const day = Number(plan.startsOn.slice(8));
  return `${text}, el día ${day}${day > 28 ? " o el último del mes" : ""}`;
}

export const reminderMoment = (at: Date | string, timeZone: string): string =>
  new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));

export const REMINDER_LIMITS = { title: 160, notes: 1000 } as const;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Usa una hora como 09:00");
const day = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/, "Elige una fecha").refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}, "Esa fecha no existe");

export const reminderSchema = z.object({
  title: z.string().trim().min(1, "Escribe qué quieres recordar").max(REMINDER_LIMITS.title),
  notes: z.string().trim().max(REMINDER_LIMITS.notes).nullish().transform((value) => value || null),
  /** Sin indicarlo, quien lo crea. */
  assignedUserId: z.string().min(1).max(255).nullish(),
  repeat: z.enum(REMINDER_REPEATS),
  every: z.number().int().min(1).default(1),
  startsOn: day,
  atTime: time,
  /** El formulario manda vacío cuando no hay última hora. */
  untilTime: z.union([time, z.literal("")]).nullish().transform((value) => value || null),
}).superRefine((value, ctx) => {
  const { max, many } = REPEAT_OPTIONS[value.repeat];
  if (value.every > max) ctx.addIssue({ code: "custom", path: ["every"], message: value.repeat === "once" ? "Una sola vez no se repite" : `Hasta ${max} ${many}` });
  if (value.untilTime && value.repeat === "hours" && value.untilTime <= value.atTime) ctx.addIssue({ code: "custom", path: ["untilTime"], message: "La última hora debe ser después de la primera" });
}).transform((value) => ({ ...value, untilTime: value.repeat === "hours" ? value.untilTime : null }));
export type ReminderInput = z.infer<typeof reminderSchema>;

export const REMINDER_GROUPS = { vencidas: "Vencidas", hoy: "Hoy", proximas: "Próximas", pausados: "En pausa", hechos: "Hechos" } as const;
export type ReminderGroup = keyof typeof REMINDER_GROUPS;

export type ReminderDto = ReminderPlan & {
  id: string;
  title: string;
  notes: string | null;
  assignedUserId: string | null;
  assignedName: string | null;
  active: boolean;
  group: ReminderGroup;
  /** La vez que falta atender. */
  at: string | null;
  /** Ya pasó su hora y sigue sin atenderse. */
  waiting: boolean;
  doneToday: boolean;
};

type State = { repeat: ReminderRepeat; active: boolean; nextAt: Date | null; pendingAt: Date | null; lastDoneAt: Date | null };

/** La vez por atender. Si el aviso aún no sale (o están apagados), manda el reloj. */
export const waitingSince = (row: Pick<State, "nextAt" | "pendingAt">, now: Date): Date | null =>
  row.nextAt && row.nextAt <= now ? row.nextAt : row.pendingAt;

export function reminderState(row: State, timeZone: string, now: Date): Pick<ReminderDto, "group" | "at" | "waiting" | "doneToday"> {
  const today = dayIsoInTz(now, timeZone);
  const late = waitingSince(row, now);
  const at = late ?? row.nextAt;
  const doneToday = row.lastDoneAt !== null && dayIsoInTz(row.lastDoneAt, timeZone) === today;
  const base = { at: at?.toISOString() ?? null, waiting: late !== null, doneToday };
  if (!row.active) return { ...base, group: "pausados", at: null, waiting: false };
  if (!at) return { ...base, group: "hechos" };
  const atDay = dayIsoInTz(at, timeZone);
  return { ...base, group: atDay < today ? "vencidas" : atDay === today ? "hoy" : "proximas" };
}

/** Avance del día: lo atendido hoy contra eso más lo que hoy sigue esperando. */
export function dayProgress(reminders: Pick<ReminderDto, "group" | "doneToday" | "waiting">[]): { done: number; total: number } {
  const open = reminders.filter((item) => item.waiting || (item.group === "hoy" && !item.doneToday)).length;
  const done = reminders.filter((item) => item.doneToday && !item.waiting).length;
  return { done, total: done + open };
}
