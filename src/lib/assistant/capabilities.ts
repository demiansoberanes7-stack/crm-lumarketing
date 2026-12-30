import { z } from "zod";
import type { Permission } from "@/lib/auth/permissions";

/**
 * Qué puede hacer la IA de apoyo (Inicio) y hasta dónde. Es la lista cerrada que
 * comparten el servidor y la pantalla de Ajustes: lo que no está aquí no existe
 * para la IA. Diseño completo en docs/ia-y-sistema.md.
 */
export const LEVELS = ["apagada", "propone", "sola"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<Level, string> = { apagada: "Apagada", propone: "Pide permiso", sola: "Lo hace sola" };

type Capability = {
  label: string;
  description: string;
  /** Tope fijo en el código: ninguna pantalla lo sube. */
  max: Level;
  /** Lo que vale mientras el propietario no elija. */
  initial: Level;
  /** Permiso de la persona que lo pide; además se comprueba que el registro sea suyo. */
  permission?: Permission;
  /** Acciones por negocio y día. Frena un error que se repite. */
  dailyLimit?: number;
};

export const CAPABILITIES = {
  consultar: { label: "Responder preguntas y dar resúmenes", description: "Consulta los datos del CRM que puede ver quien pregunta.", max: "sola", initial: "sola" },
  contactos: { label: "Crear contactos", description: "«Crea contacto Juan Pérez 664 123 4567».", max: "sola", initial: "sola", permission: "contacts:write" },
  notas_ficha: { label: "Notas y estatus del cliente", description: "«Agrega nota a Juan: pidió informes».", max: "sola", initial: "sola", permission: "contacts:write" },
  tareas: { label: "Crear tareas", description: "«Crea tarea llamar al notario».", max: "sola", initial: "sola" },
  mover_etapa: { label: "Mover en el Pipeline", description: "Cambia la etapa mientras la oportunidad siga abierta.", max: "sola", initial: "sola", permission: "contacts:write" },
  cerrar_oportunidad: { label: "Marcar una oportunidad como ganada", description: "Convierte a la persona en cliente, por eso siempre pide permiso.", max: "propone", initial: "propone", permission: "contacts:write" },
  mensajes: { label: "Escribir a clientes", description: "Mensajes y fichas de propiedades por el chat del cliente. Siempre pide permiso.", max: "propone", initial: "propone", permission: "conversations:write", dailyLimit: 100 },
  cotizaciones: { label: "Crear y enviar cotizaciones", description: "Con un producto o propiedad del inventario. Siempre pide permiso.", max: "propone", initial: "propone", permission: "quotes:write", dailyLimit: 50 },
} as const satisfies Record<string, Capability>;
export type CapabilityKey = keyof typeof CAPABILITIES;
export const CAPABILITY_KEYS = Object.keys(CAPABILITIES) as CapabilityKey[];
export const capability = (key: CapabilityKey): Capability => CAPABILITIES[key];

export const isCapability = (value: string): value is CapabilityKey => Object.hasOwn(CAPABILITIES, value);
const rank = (level: Level) => LEVELS.indexOf(level);

/** El nivel que de verdad vale: lo guardado, sin pasar del tope. */
export function effectiveLevel(key: CapabilityKey, stored?: string | null): Level {
  const { max, initial } = capability(key);
  const wanted = LEVELS.find((level) => level === stored) ?? initial;
  return rank(wanted) > rank(max) ? max : wanted;
}

export const levelsFor = (key: CapabilityKey): Level[] => LEVELS.filter((level) => rank(level) <= rank(capability(key).max) && !(key === "consultar" && level === "propone"));

export type CapabilityLevels = Record<CapabilityKey, Level>;

export const levelChangeSchema = z.object({
  capability: z.enum(CAPABILITY_KEYS as [CapabilityKey, ...CapabilityKey[]]),
  level: z.enum(LEVELS),
}).strict().refine((value) => levelsFor(value.capability).includes(value.level), { path: ["level"], message: "Esa función no admite ese nivel" });

/** Un permiso pendiente se olvida al día siguiente: lo que era cierto ayer puede no serlo hoy. */
export const PROPOSAL_HOURS = 24;
export type ProposalStatus = "propuesta" | "ejecutando" | "hecha" | "descartada" | "fallida" | "vencida";
export type Proposal = { id: string; label: string; summary: string; status: ProposalStatus; result: string | null };

export const offMessage = (key: CapabilityKey) =>
  `La función «${capability(key).label}» está apagada para la IA. El propietario la enciende en Ajustes → Agente → Capacidades. No hice ningún cambio.`;
