import { isValidTimeZone } from "@/lib/time/slots";
import { DEFAULT_CONTACT_TYPE_LABELS, normalizeContactTypeLabels, type ContactTypeLabels } from "@/lib/contact-type-labels";

/**
 * Business settings — datos de la empresa que aparecen en cotizaciones PDF.
 * Se guardan en `organization.metadata.businessSettings` (mismo patrón que Branding).
 */

export type FichaDesign = {
  headerText: string;
  subtitle: string;
  cta: string;
  flyerTagline: string;
  footer: string;
  notice: string;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  headerColor: string;
  labelColor: string;
  buttonColor: string;
  showPrice: boolean;
  showLocation: boolean;
  showRooms: boolean;
  showBathrooms: boolean;
  showParking: boolean;
  showSurface: boolean;
  showFinancing: boolean;
  showDescription: boolean;
  showAdvisor: boolean;
  showPhone: boolean;
  showLogo: boolean;
  showCode: boolean;
  showPhotos: boolean;
};

export const DEFAULT_FICHA_DESIGN: FichaDesign = {
  headerText: "LUMARK PROPIEDADES",
  subtitle: "Ficha técnica de propiedad",
  cta: "Agenda una visita",
  flyerTagline: "ASESORIAS TOTALMENTE GRATIS",
  footer: "CRM Lumark · Información comercial",
  notice: "",
  primaryColor: "#1e3a8a",
  secondaryColor: "#2563eb",
  backgroundColor: "#f3f6fb",
  textColor: "#111827",
  headerColor: "#1e3a8a",
  labelColor: "#6b7280",
  buttonColor: "#2563eb",
  showPrice: true,
  showLocation: true,
  showRooms: true,
  showBathrooms: true,
  showParking: true,
  showSurface: true,
  showFinancing: true,
  showDescription: true,
  showAdvisor: true,
  showPhone: true,
  showLogo: true,
  showCode: true,
  showPhotos: true,
};

export type BusinessSettings = {
  companyName: string;
  legalRepresentativeName: string;
  rfc: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  website: string;
  timezone: string;
  /** Honorario comercial general, en puntos base (400 = 4%). */
  commissionRateBps: number;
  /** ¿Las cotizaciones nuevas llevan IVA? En cada una se puede cambiar. */
  chargeTax: boolean;
  /** Pesos mexicanos por dólar estadounidense para conversiones del dashboard. */
  usdMxnRate: number | null;
  fichaDesign: FichaDesign;
  /** Etiquetas configurables; las claves `cliente`/`prospecto` siguen internas. */
  contactTypeLabels: ContactTypeLabels;
};

/** IVA general, en porcentaje. */
export const TAX_RATE = 16;

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  companyName: "",
  legalRepresentativeName: "",
  rfc: "",
  address: "",
  phone: "",
  email: "",
  logoUrl: "",
  website: "",
  timezone: "America/Tijuana",
  commissionRateBps: 400,
  chargeTax: true,
  usdMxnRate: null,
  fichaDesign: DEFAULT_FICHA_DESIGN,
  contactTypeLabels: DEFAULT_CONTACT_TYPE_LABELS,
};

function hexColor(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

export function normalizeFichaDesign(
  input: Partial<FichaDesign> | null | undefined
): FichaDesign {
  const base = { ...DEFAULT_FICHA_DESIGN, ...(input ?? {}) };
  const text = (value: unknown, fallback: string, max: number) =>
    typeof value === "string" ? value.trim().slice(0, max) || fallback : fallback;
  const bool = (value: unknown, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;
  return {
    headerText: text(base.headerText, DEFAULT_FICHA_DESIGN.headerText, 120),
    subtitle: text(base.subtitle, DEFAULT_FICHA_DESIGN.subtitle, 160),
    cta: text(base.cta, DEFAULT_FICHA_DESIGN.cta, 120),
    flyerTagline: text(base.flyerTagline, DEFAULT_FICHA_DESIGN.flyerTagline, 120),
    footer: text(base.footer, DEFAULT_FICHA_DESIGN.footer, 160),
    notice: text(base.notice, DEFAULT_FICHA_DESIGN.notice, 500),
    primaryColor: hexColor(base.primaryColor, DEFAULT_FICHA_DESIGN.primaryColor),
    secondaryColor: hexColor(base.secondaryColor, DEFAULT_FICHA_DESIGN.secondaryColor),
    backgroundColor: hexColor(base.backgroundColor, DEFAULT_FICHA_DESIGN.backgroundColor),
    textColor: hexColor(base.textColor, DEFAULT_FICHA_DESIGN.textColor),
    headerColor: hexColor(base.headerColor, DEFAULT_FICHA_DESIGN.headerColor),
    labelColor: hexColor(base.labelColor, DEFAULT_FICHA_DESIGN.labelColor),
    buttonColor: hexColor(base.buttonColor, DEFAULT_FICHA_DESIGN.buttonColor),
    showPrice: bool(base.showPrice, DEFAULT_FICHA_DESIGN.showPrice),
    showLocation: bool(base.showLocation, DEFAULT_FICHA_DESIGN.showLocation),
    showRooms: bool(base.showRooms, DEFAULT_FICHA_DESIGN.showRooms),
    showBathrooms: bool(base.showBathrooms, DEFAULT_FICHA_DESIGN.showBathrooms),
    showParking: bool(base.showParking, DEFAULT_FICHA_DESIGN.showParking),
    showSurface: bool(base.showSurface, DEFAULT_FICHA_DESIGN.showSurface),
    showFinancing: bool(base.showFinancing, DEFAULT_FICHA_DESIGN.showFinancing),
    showDescription: bool(base.showDescription, DEFAULT_FICHA_DESIGN.showDescription),
    showAdvisor: bool(base.showAdvisor, DEFAULT_FICHA_DESIGN.showAdvisor),
    showPhone: bool(base.showPhone, DEFAULT_FICHA_DESIGN.showPhone),
    showLogo: bool(base.showLogo, DEFAULT_FICHA_DESIGN.showLogo),
    showCode: bool(base.showCode, DEFAULT_FICHA_DESIGN.showCode),
    showPhotos: bool(base.showPhotos, DEFAULT_FICHA_DESIGN.showPhotos),
  };
}

export function normalizeBusinessSettings(
  input: Partial<BusinessSettings> | null | undefined
): BusinessSettings {
  return {
    companyName: input?.companyName?.trim().slice(0, 200) ?? DEFAULT_BUSINESS_SETTINGS.companyName,
    legalRepresentativeName: input?.legalRepresentativeName?.trim().slice(0, 200) ?? DEFAULT_BUSINESS_SETTINGS.legalRepresentativeName,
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
    chargeTax: typeof input?.chargeTax === "boolean" ? input.chargeTax : DEFAULT_BUSINESS_SETTINGS.chargeTax,
    usdMxnRate: typeof input?.usdMxnRate === "number" && Number.isFinite(input.usdMxnRate) && input.usdMxnRate > 0 && input.usdMxnRate <= 100000
      ? input.usdMxnRate
      : null,
    fichaDesign: normalizeFichaDesign(input?.fichaDesign),
    contactTypeLabels: normalizeContactTypeLabels(input?.contactTypeLabels),
  };
}
