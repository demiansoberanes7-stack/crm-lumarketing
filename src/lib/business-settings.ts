import { isValidTimeZone } from "@/lib/time/slots";

/**
 * Business settings — datos de la empresa que aparecen en cotizaciones PDF.
 * Se guardan en `organization.metadata.businessSettings` (mismo patrón que Branding).
 */

export type BusinessSettings = {
  companyName: string;
  rfc: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  website: string;
  timezone: string;
  /** Honorario comercial general, en puntos base (400 = 4%). */
  commissionRateBps: number;
};

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  companyName: "",
  rfc: "",
  address: "",
  phone: "",
  email: "",
  logoUrl: "",
  website: "",
  timezone: "America/Tijuana",
  commissionRateBps: 400,
};

export function normalizeBusinessSettings(
  input: Partial<BusinessSettings> | null | undefined
): BusinessSettings {
  return {
    companyName: input?.companyName?.trim().slice(0, 200) ?? DEFAULT_BUSINESS_SETTINGS.companyName,
    rfc: input?.rfc?.trim().slice(0, 20) ?? DEFAULT_BUSINESS_SETTINGS.rfc,
    address: input?.address?.trim().slice(0, 500) ?? DEFAULT_BUSINESS_SETTINGS.address,
    phone: input?.phone?.trim().slice(0, 30) ?? DEFAULT_BUSINESS_SETTINGS.phone,
    email: input?.email?.trim().slice(0, 254) ?? DEFAULT_BUSINESS_SETTINGS.email,
    logoUrl: input?.logoUrl?.trim().slice(0, 1024) ?? DEFAULT_BUSINESS_SETTINGS.logoUrl,
    website: input?.website?.trim().slice(0, 254) ?? DEFAULT_BUSINESS_SETTINGS.website,
    timezone: input?.timezone && isValidTimeZone(input.timezone)
      ? input.timezone
      : DEFAULT_BUSINESS_SETTINGS.timezone,
    commissionRateBps: Number.isFinite(input?.commissionRateBps)
      ? Math.max(0, Math.min(10000, Math.round(Number(input?.commissionRateBps))))
      : DEFAULT_BUSINESS_SETTINGS.commissionRateBps,
  };
}
