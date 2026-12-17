import { z } from "zod";

/**
 * Contratos públicos del dominio Contactos. Los handlers y otros módulos pueden
 * validar entradas/salidas contra estos esquemas sin importar capas internas.
 */

export const contactIdSchema = z.string().min(1).max(255);

export const contactSourceSchema = z.enum([
  "anuncio",
  "organico",
  "referido",
  "conocido",
  "compra",
  "otro",
]);

export const contactErrorCodeSchema = z.enum([
  "name",
  "phone",
  "medium",
  "member",
  "duplicate",
  "no_stage",
  "pipeline",
  "not_found",
]);

export const createContactContract = z.object({
  name: z.string().trim().max(120).optional(),
  phone: z.string().optional(),
  notes: z.string().max(4000).optional(),
  source: contactSourceSchema.optional(),
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  stageId: z.string().min(1).optional(),
  isCustomer: z.boolean().optional(),
  isDraft: z.boolean().optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
});

export const updateContactContract = z.object({
  contactId: contactIdSchema,
  name: z.string().trim().max(120).optional(),
  phone: z.string().nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  source: contactSourceSchema.nullable().optional(),
  isCustomer: z.boolean().optional(),
  isDraft: z.boolean().optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
  amountCents: z.number().int().nullable().optional(),
  priority: z.enum(["alta", "media", "baja"]).nullable().optional(),
  customerStatus: z.enum(["activo", "pausado", "cerrado", "perdido"]).nullable().optional(),
});

export const contactRecordContract = z.object({
  id: contactIdSchema,
  organizationId: z.string().min(1),
  channel: z.string(),
  waIdentity: z.string(),
  phone: z.string().nullable(),
  waUserId: z.string().nullable(),
  name: z.string(),
  nameSource: z.string(),
  createdBy: z.string().nullable(),
  assignedAt: z.date().nullable(),
  assignedUserId: z.string().nullable(),
  notes: z.string().nullable(),
  rfc: z.string().nullable(),
  address: z.string().nullable(),
  birthDate: z.string().nullable(),
  birthPlace: z.string().nullable(),
  occupation: z.string().nullable(),
  maritalStatus: z.string().nullable(),
  ficha: z.unknown(),
  source: z.string().nullable(),
  email: z.string().nullable(),
  creditType: z.string().nullable(),
  budget: z.string().nullable(),
  zoneOfInterest: z.string().nullable(),
  purchaseProduct: z.string().nullable(),
  purchaseDate: z.date().nullable(),
  purchaseAmountCents: z.number().nullable(),
  medium: z.string().nullable(),
  mediumDetail: z.string().nullable(),
  customerSince: z.date().nullable(),
  customerStatus: z.string().nullable(),
  isDraft: z.boolean(),
  commissionRateBps: z.number().nullable(),
  acquisitionChannelId: z.string().nullable(),
  waMarketingOptInAt: z.date().nullable(),
  waMarketingOptInSource: z.string().nullable(),
  waMarketingOptInBy: z.string().nullable(),
  archivedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
