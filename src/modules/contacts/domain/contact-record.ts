/**
 * DTO de dominio del contacto: todos los campos de `schema.contact`, escritos
 * a mano para que `domain/` no dependa de Drizzle. La capa de infraestructura
 * es la única que conoce las filas del ORM y las mapea a este tipo.
 *
 * Las fechas viajan como `Date` (formato de Drizzle); la serialización HTTP
 * las convierte a ISO en `application/serialize-contact.ts`.
 */
export type ContactRecord = {
  id: string;
  organizationId: string;
  channel: string;
  waIdentity: string;
  phone: string | null;
  waUserId: string | null;
  name: string;
  nameSource: string;
  createdBy: string | null;
  assignedAt: Date | null;
  assignedUserId: string | null;
  notes: string | null;
  rfc: string | null;
  address: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  occupation: string | null;
  maritalStatus: string | null;
  ficha: unknown;
  source: string | null;
  email: string | null;
  creditType: string | null;
  budget: string | null;
  zoneOfInterest: string | null;
  purchaseProduct: string | null;
  purchaseDate: Date | null;
  purchaseAmountCents: number | null;
  medium: string | null;
  mediumDetail: string | null;
  customerSince: Date | null;
  customerStatus: string | null;
  isDraft: boolean;
  commissionRateBps: number | null;
  acquisitionChannelId: string | null;
  waMarketingOptInAt: Date | null;
  waMarketingOptInSource: string | null;
  waMarketingOptInBy: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Etapa + lead principal del contacto (lectura 1:1 de la UI y el MCP). */
export type ContactStageRow = {
  stage: {
    id: string;
    name: string;
    position: number;
    kind: string;
  };
  lead: {
    id: string;
    priority: "alta" | "media" | "baja" | null;
    amountCents: number | null;
    isPrimary: boolean;
  };
};
