import { z } from "zod";
import { parseFormLead, type MetaAnswer, type ParsedFormLead } from "@/lib/meta-form-lead";

/**
 * Lo que entrega Google Ads por cada formulario de clientes potenciales.
 * https://developers.google.com/google-ads/webhook/docs/implementation
 * Google puede agregar campos: lo desconocido se ignora, no se rechaza.
 */
const id = z.union([z.string().max(64), z.number()]).transform(String).optional();
export const googleLeadSchema = z.object({
  lead_id: z.string().min(1).max(500),
  google_key: z.string().max(200),
  is_test: z.boolean().optional(),
  form_id: id,
  campaign_id: id,
  adgroup_id: id,
  creative_id: id,
  gcl_id: z.string().max(255).optional(),
  lead_submit_time: z.string().max(64).optional(),
  user_column_data: z.array(z.object({
    column_id: z.string().max(500).optional(),
    column_name: z.string().max(500).optional(),
    string_value: z.string().max(2000).optional(),
  })).max(100).default([]),
});
export type GoogleLead = z.infer<typeof googleLeadSchema>;

/** Columnas de Google con el nombre que ya entiende el alta de formularios. */
const COLUMNS: Record<string, string> = {
  FULL_NAME: "full_name", FIRST_NAME: "first_name", LAST_NAME: "last_name",
  PHONE_NUMBER: "phone_number", PHONE_NUMBER_VERIFIED: "phone_number", WORK_PHONE: "work_phone_number",
  EMAIL: "email", WORK_EMAIL: "work_email", CITY: "city", REGION: "state", POSTAL_CODE: "zip_code",
  STREET_ADDRESS: "street_address", COMPANY_NAME: "company_name", JOB_TITLE: "job_title",
  PROPERTY_TYPE: "tipo de propiedad", PRICE_RANGE: "presupuesto", NUMBER_OF_BEDROOMS: "recámaras",
  PROPERTY_COMMUNITY: "zona de interés", PREFERRED_LOCATION: "zona de interés", PURCHASE_TIMELINE: "plazo",
};

export function parseGoogleLead(lead: GoogleLead): { lead: ParsedFormLead; campaignName: string | null; submittedAt: Date } {
  const answers = lead.user_column_data.flatMap((column): MetaAnswer[] => {
    const value = column.string_value?.trim();
    if (!value) return [];
    return [{ name: COLUMNS[column.column_id ?? ""] ?? (column.column_name || column.column_id || "Respuesta"), values: [value] }];
  });
  // Google manda el número de la campaña, no su nombre.
  const campaignName = lead.campaign_id ? `Google Ads ${lead.campaign_id}` : null;
  const at = new Date(lead.lead_submit_time ?? "");
  return {
    lead: parseFormLead(answers, { provider: "Google Ads", formName: lead.form_id ?? null, campaignName, adName: null, platform: null }),
    campaignName,
    submittedAt: Number.isNaN(at.getTime()) || at.getTime() > Date.now() ? new Date() : at,
  };
}
