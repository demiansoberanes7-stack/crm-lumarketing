import { effectiveSource } from "@/server/contact-source";
import { isMediumValue, isSocialNetwork } from "@/modules/contacts/domain/medium";
import type { ContactRecord } from "@/modules/contacts/domain/contact-record";
import type { FichaDto, PriorityValue } from "@/lib/types";

/**
 * Mapa de salida canónico del contacto. Puro: recibe el DTO de dominio y los
 * datos enriquecidos (etapa, prioridad, monto, responsable) y produce la forma
 * exacta que consumen la API, el MCP y los clientes. Ningún campo se omite:
 * `ficha` viaja siempre, aunque esté vacía.
 */
export function serializeContact(
  c: ContactRecord,
  stageName: string | null = null,
  priority: PriorityValue | null = null,
  amountCents: number | null = null,
  assignedUserName: string | null = null
) {
  return {
    id: c.id,
    assignedUserId: c.assignedUserId,
    assignedUserName,
    name: c.name,
    phone: c.phone,
    notes: c.notes,
    rfc: c.rfc,
    address: c.address,
    birthDate: c.birthDate,
    birthPlace: c.birthPlace,
    occupation: c.occupation,
    maritalStatus: c.maritalStatus,
    channel: c.channel,
    estado: c.customerSince ? ("cliente" as const) : ("prospecto" as const),
    customerStatus: c.customerStatus as "activo" | "pausado" | "cerrado" | "perdido" | null,
    commissionRateBps: c.commissionRateBps,
    isDraft: c.isDraft,
    stageName,
    amountCents,
    archivedAt: c.archivedAt?.toISOString() ?? null,
    source: effectiveSource(c.source),
    email: c.email,
    creditType: c.creditType,
    budget: c.budget,
    zoneOfInterest: c.zoneOfInterest,
    purchaseProduct: c.purchaseProduct,
    purchaseDate: c.purchaseDate?.toISOString() ?? null,
    purchaseAmountCents: c.purchaseAmountCents,
    // Nace NULL como `source`: nadie captura a mano el medio de los cientos de
    // contactos ya existentes, y un valor inventado en el listado sería peor
    // que "sin capturar".
    medium: isMediumValue(c.medium) ? c.medium : null,
    mediumDetail:
      c.medium === "red_social" && isSocialNetwork(c.mediumDetail)
        ? c.mediumDetail
        : null,
    priority,
    // Viaja siempre, aunque esté vacía: la pantalla necesita distinguir "aún
    // no la han llenado" de "este contacto no la trae".
    ficha: (c.ficha as FichaDto | null) ?? {},
    waMarketingOptInAt: c.waMarketingOptInAt?.toISOString() ?? null,
    waMarketingOptInSource: c.waMarketingOptInSource,
  };
}
