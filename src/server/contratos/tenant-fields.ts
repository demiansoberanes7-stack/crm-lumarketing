import type { BusinessSettings } from "@/lib/business-settings";

/** Contract party fields are always bound to the authenticated tenant. */
export function withTenantContractFields(
  fields: Record<string, string>,
  business: BusinessSettings
): Record<string, string> {
  return {
    ...fields,
    CORREDORA: business.companyName,
    RFC_CORREDORA: business.rfc,
    REPRESENTANTE_CORREDORA: business.legalRepresentativeName,
    DOMICILIO_CORREDORA: business.address,
    TELEFONOS_CORREDORA: business.phone,
  };
}
