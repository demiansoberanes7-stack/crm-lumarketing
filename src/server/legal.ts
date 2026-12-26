import { asc } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { legalReady, type LegalCompany } from "@/lib/legal";
import { getBusinessSettings } from "@/server/business-settings";

const EMPTY: LegalCompany = { name: "", address: "", email: "", phone: "", rfc: "" };

/** Apagado por defecto: `LEGAL_PAGES=on`, y con la identidad de quien ofrece el CRM completa. */
export async function legalStatus(): Promise<{ published: boolean; company: LegalCompany }> {
  const [first] = await getDb().select({ id: schema.organization.id }).from(schema.organization)
    .orderBy(asc(schema.organization.createdAt), asc(schema.organization.id)).limit(1);
  const business = first ? await getBusinessSettings(first.id) : null;
  const company = business
    ? { name: business.companyName ?? "", address: business.address ?? "", email: business.email ?? "", phone: business.phone ?? "", rfc: business.rfc ?? "" }
    : EMPTY;
  return { published: getEnv().LEGAL_PAGES?.trim().toLowerCase() === "on" && legalReady(company), company };
}
