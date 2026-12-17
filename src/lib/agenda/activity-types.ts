/**
 * Tipos de actividad del calendario operativo.
 *
 * La clave es la que se persiste en `booking.activity_type`; el color es el que
 * pinta la rejilla en día, semana y mes, y el que se repite en la leyenda.
 */
export const ACTIVITY_TYPES = [
  { id: "tarea", label: "Tarea", color: "#2563eb", needsContact: false },
  { id: "cita", label: "Cita", color: "#16a34a", needsContact: true },
  { id: "visita", label: "Visita a inmueble", color: "#0d9488", needsContact: true },
  { id: "alianza", label: "Alianza", color: "#7c3aed", needsContact: false },
  { id: "deuda", label: "Deuda", color: "#dc2626", needsContact: false },
  { id: "capacitacion", label: "Capacitación", color: "#ea580c", needsContact: false },
  { id: "pago_servicio", label: "Pago de servicio", color: "#ca8a04", needsContact: false },
  { id: "bloqueo", label: "Bloqueo", color: "#64748b", needsContact: false },
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number]["id"];
export type ActivityTypeId = ActivityType;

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
