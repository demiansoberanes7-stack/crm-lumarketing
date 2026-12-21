/**
 * Tipos de actividad del calendario operativo.
 *
 * La clave es la que se persiste en `booking.activity_type`; el color es el que
 * pinta la rejilla en día, semana y mes, y el que se repite en la leyenda.
 */
export const ACTIVITY_TYPES = [
  { id: "tarea", label: "Tarea", color: "#a855f7", needsContact: false },
  { id: "cita", label: "Cita", color: "#f472b6", needsContact: true },
  { id: "alianza", label: "Alianza", color: "#7c3aed", needsContact: false },
  { id: "deuda", label: "Deuda", color: "#dc2626", needsContact: false },
  { id: "capacitacion", label: "Capacitación", color: "#ea580c", needsContact: false },
  { id: "pago_servicio", label: "Pago de servicio", color: "#60a5fa", needsContact: false },
  { id: "bloqueo", label: "Bloqueo", color: "#64748b", needsContact: false },
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number]["id"];
export type ActivityTypeId = ActivityType;

/** Tipos que se muestran como filtros en la rejilla del calendario. */
export const CALENDAR_FILTER_TYPES = [
  { id: "tarea", label: "Tarea", color: "#a855f7" },
  { id: "cita", label: "Cita", color: "#f472b6" },
  { id: "pago_servicio", label: "Pago", color: "#60a5fa" },
] as const satisfies ReadonlyArray<{
  id: ActivityType;
  label: string;
  color: string;
}>;

export const ACTIVITY_TYPE_IDS = ACTIVITY_TYPES.map((item) => item.id) as [
  ActivityType,
  ...ActivityType[],
];

export function activityTypeColor(id: ActivityType): string {
  return ACTIVITY_TYPES.find((item) => item.id === id)?.color ?? "#64748b";
}

export function activityTypeLabel(id: ActivityType): string {
  return ACTIVITY_TYPES.find((item) => item.id === id)?.label ?? id;
}

export function activityNeedsContact(id: ActivityType): boolean {
  return ACTIVITY_TYPES.find((item) => item.id === id)?.needsContact ?? false;
}
