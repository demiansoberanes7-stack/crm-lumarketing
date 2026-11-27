import { z } from "zod";

const fiscalField = z.string().trim().min(1).max(30).nullable().optional();

export const createParteSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    kind: z.enum(["fisica", "moral"]),
    contactId: z.string().trim().min(1).max(255).nullable().optional(),
    rfc: fiscalField,
    curp: fiscalField,
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict();

export type CreateParteInput = z.infer<typeof createParteSchema>;

export const patchParteSchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    kind: z.enum(["fisica", "moral"]).optional(),
    contactId: z.string().trim().min(1).max(255).nullable().optional(),
    rfc: fiscalField,
    curp: fiscalField,
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Incluye al menos un campo para actualizar",
  });

export type PatchParteInput = z.infer<typeof patchParteSchema>;

export const revealParteSchema = z
  .object({
    fields: z.array(z.enum(["rfc", "curp"])).min(1),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export const assignParteSchema = z
  .object({
    parteId: z.string().trim().min(1).max(255),
    ownershipPercent: z.number().min(0).max(100).nullable().optional(),
    validFrom: z.coerce.date().nullable().optional(),
    validTo: z.coerce.date().nullable().optional(),
  })
  .strict()
  .refine(
    (value) => !value.validFrom || !value.validTo || value.validTo >= value.validFrom,
    { message: "validTo debe ser posterior o igual a validFrom" }
  );
