/** Un pendiente de la entrada de Inicio: qué es, de quién y a dónde lleva. */
export type PendingItem = {
  kind: "chat" | "cita" | "tarea" | "cobro";
  id: string;
  title: string;
  detail: string;
  at: string | null;
  cents: number | null;
  currency?: string;
  href: string;
};

/** Días entre hoy y una fecha límite, que se guarda como un día a mediodía UTC. */
export function daysUntil(due: string, today: Date): number {
  const day = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.parse(`${due.slice(0, 10)}T00:00:00.000Z`) - day) / 86_400_000);
}

export function dayLabel(days: number): string {
  if (days === 0) return "hoy";
  if (days === 1) return "mañana";
  if (days === -1) return "ayer";
  return days < 0 ? `hace ${-days} días` : `en ${days} días`;
}

/** Atrasadas, para hoy, después y terminadas: el orden en que se trabajan. */
export type TaskGroup = "atrasadas" | "hoy" | "despues" | "terminadas" | "archivadas";
export const TASK_GROUPS: { id: TaskGroup; label: string }[] = [
  { id: "atrasadas", label: "Atrasadas" },
  { id: "hoy", label: "Hoy" },
  { id: "despues", label: "Después" },
  { id: "terminadas", label: "Terminadas" },
  { id: "archivadas", label: "Archivadas" },
];
export function taskGroup(task: { estado: string; dueDate: string | null; archivedAt?: string | null }, today: Date): TaskGroup {
  if (task.archivedAt) return "archivadas";
  if (task.estado === "terminado") return "terminadas";
  if (!task.dueDate) return "despues";
  const days = daysUntil(task.dueDate, today);
  return days < 0 ? "atrasadas" : days === 0 ? "hoy" : "despues";
}
