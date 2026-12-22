import { z } from "zod";

export const PROPERTY_TYPES = [
  "casa",
  "departamento",
  "terreno",
  "local",
  "otro",
] as const;
export const PROPERTY_OPERATIONS = ["venta", "renta"] as const;
export const PROPERTY_CURRENCIES = ["MXN", "USD"] as const;

const coordinatesSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  })
  .strict();

const propertyFields = {
  code: z.string().trim().min(1).max(50),
  type: z.enum(PROPERTY_TYPES),
  address: z.string().trim().min(1).max(500),
  city: z.string().trim().min(1).max(120),
  neighborhood: z.string().trim().min(1).max(120),
  areaM2: z.number().positive().max(1_000_000).nullable().optional(),
  bedrooms: z.number().int().min(0).max(200).nullable().optional(),
  bathrooms: z.number().min(0).max(200).nullable().optional(),
  parking: z.number().int().min(0).max(200).nullable().optional(),
  description: z.string().max(10_000).nullable().optional(),
  coordinates: coordinatesSchema.nullable().optional(),
} as const;

export const createPropertySchema = z
  .object({
    property: z.object(propertyFields).strict(),
    listing: z.object({
      operation: z.enum(PROPERTY_OPERATIONS),
      priceCents: z.number().int().safe().min(0),
      currency: z.enum(PROPERTY_CURRENCIES),
    }).strict(),
  })
  .strict();

export type CreatePropertyInput = z.infer<typeof createPropertySchema>;
export const createPropertyListingSchema = createPropertySchema.shape.listing;
export type CreatePropertyListingInput = z.infer<typeof createPropertyListingSchema>;

export const patchPropertyListingSchema = z
  .object({
    priceCents: z.number().int().safe().min(0),
    currency: z.enum(PROPERTY_CURRENCIES),
    expectedPriceCents: z.number().int().safe().min(0),
    expectedCurrency: z.enum(PROPERTY_CURRENCIES),
  })
  .strict();

export type PatchPropertyListingInput = z.infer<typeof patchPropertyListingSchema>;

export const patchPropertySchema = z
  .object({ property: z.object(propertyFields).partial().strict() })
  .strict()
  .refine((input) => Object.keys(input.property).length > 0, {
    message: "Incluye al menos un campo de propiedad para actualizar",
  });

export type PatchPropertyInput = z.infer<typeof patchPropertySchema>;
