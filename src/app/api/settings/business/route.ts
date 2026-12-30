import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getBusinessSettings, saveBusinessSettings } from "@/server/business-settings";
import { isValidTimeZone } from "@/lib/time/slots";
import { requirePermission } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

const isAdministrator = (role: string) => role === "owner" || role === "admin";

export const GET = withAuth(async (session) => {
  if (!isAdministrator(session.role) && !requirePermission(session, "contratos:access")) return apiError(403, "forbidden", "No tienes permiso para consultar los datos de la empresa.");
  const settings = await getBusinessSettings(session.organizationId);
  return Response.json({ settings });
});

const putSchema = z.object({
  companyName: z.string().max(200).optional(),
  legalRepresentativeName: z.string().max(200).optional(),
  rfc: z.string().max(20).optional(),
  address: z.string().max(500).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().max(254).optional(),
  logoUrl: z.string().max(1024).optional(),
  website: z.string().max(254).optional(),
  timezone: z.string().max(64).refine(isValidTimeZone, "Zona horaria inválida").optional(),
  commissionRateBps: z.number().int().min(0).max(10000).optional(),
  chargeTax: z.boolean().optional(),
  usdMxnRate: z.number().positive().max(100000).nullable().optional(),
  contactTypeLabels: z.object({
    cliente: z.string().trim().min(1).max(50),
    prospecto: z.string().trim().min(1).max(50),
    renta: z.string().trim().min(1).max(50).optional(),
  }).optional(),
});

export const PUT = withAuth(async (session, req: Request) => {
  if (!isAdministrator(session.role)) return apiError(403, "forbidden", "Solo administración puede cambiar los datos de la empresa.");
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const current = await getBusinessSettings(session.organizationId);
  const tooLong = textOverLimit([
    { label: "El nombre de la empresa", value: body.data.companyName, max: PDF_TEXT_LIMITS.companyName, previous: current.companyName },
    { label: "El representante legal", value: body.data.legalRepresentativeName, max: PDF_TEXT_LIMITS.personName, previous: current.legalRepresentativeName },
    { label: "La dirección", value: body.data.address, max: PDF_TEXT_LIMITS.companyAddress, previous: current.address },
    { label: "El correo", value: body.data.email, max: PDF_TEXT_LIMITS.companyEmail, previous: current.email },
    { label: "El sitio web", value: body.data.website, max: PDF_TEXT_LIMITS.companyWebsite, previous: current.website },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  const { contactTypeLabels, ...rest } = body.data;
  await saveBusinessSettings(session.organizationId, {
    ...rest,
    // Una pantalla abierta antes de que existiera «Renta» no manda su etiqueta.
    ...(contactTypeLabels
      ? { contactTypeLabels: { ...contactTypeLabels, renta: contactTypeLabels.renta ?? current.contactTypeLabels.renta } }
      : {}),
  });
  return Response.json({ ok: true });
});
