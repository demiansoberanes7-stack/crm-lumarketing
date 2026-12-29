import { z } from "zod";
import { normalizeContactPhone } from "@/lib/contact-creation-validation";
import { trackingSchema } from "@/lib/web-tracking";

const optional = (max: number) =>
  z.string().trim().max(max).nullish().transform((value) => value || null);

/** Diez dígitos es un número mexicano sin lada internacional: se completa con 52. */
export function normalizeLeadPhone(value: string): string {
  const digits = normalizeContactPhone(value);
  return digits.length === 10 ? `52${digits}` : digits;
}

export const channelLeadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(40).transform(normalizeLeadPhone)
    .refine((digits) => /^\d{11,15}$/.test(digits), "Indica un teléfono de 10 dígitos o con código de país"),
  email: z.union([z.literal(""), z.email().max(255)]).nullish().transform((value) => value?.toLowerCase() || null),
  leadType: z.enum(["propiedad", "asesoria_gratuita"]),
  notes: optional(2000),
  creditType: optional(120),
  budget: optional(120),
  zoneOfInterest: optional(255),
  source: optional(80),
  /** Extensiones del contrato: a qué propiedad se refiere y qué envío es. */
  propertyId: optional(255),
  requestId: z.string().trim().min(8).max(128).nullish(),
  /** De qué campaña llegó la visita (`widget/origen.js`). */
  tracking: trackingSchema,
});

export type ChannelLead = z.output<typeof channelLeadSchema>;

/** Texto de la nota: el historial del cliente conserva cada solicitud completa. */
export function leadNote(lead: ChannelLead, siteName: string, propertyName: string | null): string {
  const lines: [string, string | null][] = [
    ["Propiedad de interés", propertyName],
    [lead.leadType === "asesoria_gratuita" ? "Motivo de la asesoría" : "Mensaje", lead.notes],
    ["Correo", lead.email],
    ["Tipo de crédito", lead.creditType],
    ["Presupuesto", lead.budget],
    ["Zona de interés", lead.zoneOfInterest],
    ["Origen", lead.source],
  ];
  return [
    `${lead.leadType === "asesoria_gratuita" ? "Solicitud de asesoría gratuita" : "Solicitud sobre propiedades"} desde ${siteName}.`,
    ...lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
  ].join("\n");
}

/** Claves de la ficha del cliente. `null` borraría datos previos: lo vacío se omite. */
export function leadFicha(lead: ChannelLead, propertyName: string | null): Record<string, string> {
  const entries: [string, string | null][] = [
    ["email", lead.email],
    ["tipo_credito", lead.creditType],
    ["presupuesto", lead.budget],
    ["zona_interes", lead.zoneOfInterest],
    ["propiedad_interes", propertyName],
    ["motivo_asesoria", lead.leadType === "asesoria_gratuita" ? lead.notes : null],
  ];
  return Object.fromEntries(entries.filter((entry): entry is [string, string] => Boolean(entry[1])));
}
