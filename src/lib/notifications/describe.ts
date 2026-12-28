import { formatMoneyCents } from "@/lib/money";
import { eventDefinition, OPERATORS, PRIORITY_LABELS, type NotificationSchedule, type RuleInput } from "./catalog";

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** 15 → «15 minutos», 1440 → «1 día». */
export function humanMinutes(minutes: number): string {
  const [amount, one, many] = minutes % 1440 === 0 ? [minutes / 1440, "día", "días"] : minutes % 60 === 0 ? [minutes / 60, "hora", "horas"] : [minutes, "minuto", "minutos"];
  return `${amount} ${amount === 1 ? one : many}`;
}

export function describeSchedule(schedule: NotificationSchedule | null): string {
  if (!schedule) return "a cualquier hora";
  const days = [...new Set(schedule.days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const text = days.length === 7 ? "todos los días" : days.join() === "1,2,3,4,5" ? "de lunes a viernes" : days.map((day) => DAYS[day]).join(", ");
  return `${text}, de ${schedule.from} a ${schedule.to}`;
}

/** La regla dicha en palabras: lo que la persona confirma antes de guardar. */
export function describeRule(rule: RuleInput, names: { groups: Record<string, string>; users: Record<string, string> }): string {
  const event = eventDefinition(rule.eventType);
  const who = event.scope === "plataforma" ? ["el dueño de la instancia"] : [
    ...(rule.recipients.responsible ? ["la persona responsable"] : []),
    ...(rule.recipients.admins ? ["los administradores"] : []),
    ...rule.recipients.groupIds.map((id) => `el grupo ${names.groups[id] ?? "eliminado"}`),
    ...rule.recipients.userIds.map((id) => names.users[id] ?? "una persona que ya no está"),
  ];
  let text = `Avisar a ${new Intl.ListFormat("es").format(who) || "nadie"} cuando ocurra «${event.label}»`;
  if (event.threshold && rule.thresholdMinutes === 0) text += " (al momento)";
  else if (event.threshold && rule.thresholdMinutes) text += ` (${event.threshold.label.replace("Minutos", humanMinutes(rule.thresholdMinutes))})`;
  if (rule.conditions.length > 0) {
    const parts = rule.conditions.map(({ field, operator, value }) => {
      const definition = event.fields[field];
      const shown = definition?.type === "money" ? (formatMoneyCents(Number(value), "MXN") ?? "") : definition?.options?.[String(value)] ?? String(value);
      return `${definition?.label ?? field} ${OPERATORS[operator]} ${shown}`;
    });
    text += ` y ${parts.join(rule.match === "all" ? " y " : " o ")}`;
  }
  if (rule.minCount > 1 && rule.windowMinutes) text += `, al menos ${rule.minCount} veces en ${humanMinutes(rule.windowMinutes)}`;
  text += `. Prioridad ${PRIORITY_LABELS[rule.priority].toLowerCase()}, ${describeSchedule(rule.schedule)}.`;
  if (rule.priority === "critica" && rule.schedule) text += " Por ser crítica, llega también fuera del horario.";
  text += rule.cooldownMinutes > 0
    ? ` Si se repite sobre el mismo registro, espera ${humanMinutes(rule.cooldownMinutes)} antes de avisar otra vez.`
    : " Avisa cada vez que se repite.";
  return `${text} Como máximo ${rule.maxPerDay} al día por persona.`;
}
