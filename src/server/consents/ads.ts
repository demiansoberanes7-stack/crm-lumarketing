import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { ensureConsentSchema } from "@/server/consents/schema";

/** Permiso para mandar teléfono y correo cifrados a Meta y mostrarle anuncios. No es el de WhatsApp. */
export const ADS_CONSENT = "anuncios_meta";

/** Quién tiene hoy ese permiso: manda lo último que quedó registrado. */
export async function adsConsents(organizationId: string, contactId?: string): Promise<Set<string>> {
  await ensureConsentSchema();
  const rows = await getDb().execute<{ contact_id: string }>(sql`
    select contact_id from (
      select distinct on (contact_id) contact_id, action from contact_consent_event
      where organization_id = ${organizationId} and consent = ${ADS_CONSENT} ${contactId ? sql`and contact_id = ${contactId}` : sql``}
      order by contact_id, created_at desc, id desc
    ) latest where action = 'granted'`);
  return new Set([...rows].map((row) => row.contact_id));
}
