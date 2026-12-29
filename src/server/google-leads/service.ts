import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { parseGoogleLead, type GoogleLead } from "@/lib/google-form-lead";
import { deleteIntegration, getIntegration, saveIntegration } from "@/server/integrations";
import { recordSync } from "@/server/sync-state";
import { admitFormLead } from "@/server/leads/form-lead";

/** Google Ads entrega cada formulario en esta dirección; la clave demuestra que es el anunciante. */
type Config = { key: string; createdAt: string; testedAt: string | null };

export type GoogleLeadsView = { connected: boolean; last4: string | null; createdAt: string | null; testedAt: string | null; received: number; lastAt: string | null };

async function readConfig(organizationId: string): Promise<Config | null> {
  const saved = (await getIntegration(organizationId, "google_leads"))?.credentials as Partial<Config> | undefined;
  return saved?.key && saved.createdAt ? { key: saved.key, createdAt: saved.createdAt, testedAt: saved.testedAt ?? null } : null;
}

export async function googleLeadsView(organizationId: string): Promise<GoogleLeadsView> {
  const E = schema.attributionEvent;
  const [config, [seen]] = await Promise.all([
    readConfig(organizationId),
    getDb().select({ received: sql<number>`count(*)::int`, lastAt: sql<string | null>`to_char(max(${E.occurredAt}), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')` }).from(E)
      .where(scoped(E.organizationId, organizationId, eq(E.source, "google"), eq(E.medium, "formulario"), eq(E.touchType, "last"))),
  ]);
  return { connected: Boolean(config), last4: config?.key.slice(-4) ?? null, createdAt: config?.createdAt ?? null, testedAt: config?.testedAt ?? null, received: seen?.received ?? 0, lastAt: seen?.lastAt ?? null };
}

/** Clave nueva; la anterior deja de servir. Se entrega una sola vez. */
export async function createGoogleLeadsKey(organizationId: string): Promise<string> {
  const key = randomBytes(24).toString("base64url");
  await saveIntegration(organizationId, "google_leads", { key, createdAt: new Date().toISOString(), testedAt: null } satisfies Config);
  return key;
}

export const removeGoogleLeads = (organizationId: string) => deleteIntegration(organizationId, "google_leads");

const digest = (value: string) => createHash("sha256").update(value).digest();

const inFlight = new Set<string>();

export type ReceiveResult = "ok" | "denied" | "busy";

export async function receiveGoogleLead(organizationId: string, input: GoogleLead): Promise<ReceiveResult> {
  const config = await readConfig(organizationId);
  if (!config || !timingSafeEqual(digest(config.key), digest(input.google_key))) return "denied";
  if (input.is_test) {
    // La prueba trae datos inventados: se confirma la conexión y no se crea a nadie.
    await saveIntegration(organizationId, "google_leads", { ...config, testedAt: new Date().toISOString() });
    return "ok";
  }
  const noteId = `note_g${createHash("sha256").update(`${organizationId}:${input.lead_id}`).digest("hex").slice(0, 32)}`;
  // Google puede repetir un envío, incluso a la vez: uno lo procesa y el otro reintenta.
  if (inFlight.has(noteId)) return "busy";
  inFlight.add(noteId);
  try {
    const N = schema.contactNote;
    const [done] = await getDb().select({ id: N.id }).from(N).where(scoped(N.organizationId, organizationId, eq(N.id, noteId))).limit(1);
    if (done) return "ok";
    const { lead, campaignName, submittedAt } = parseGoogleLead(input);
    await admitFormLead(organizationId, { lead, campaignName, submittedAt, medium: "otro", mediumDetail: "Google Ads", source: "google", channel: "google_ads", distribute: true, noteId,
      facts: {
        campaignExternalId: input.campaign_id ?? null, adSetExternalId: input.adgroup_id ?? null, adExternalId: input.creative_id ?? null,
        formExternalId: input.form_id ?? null, leadExternalId: input.lead_id, clickId: input.gcl_id ?? null,
      } });
    await recordSync(organizationId, "google_leads", { records: 1 });
    return "ok";
  } finally {
    inFlight.delete(noteId);
  }
}
