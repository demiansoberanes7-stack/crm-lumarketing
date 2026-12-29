import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import { audienceChanges, audienceKey, type AudienceKey } from "@/lib/meta-audience";
import { adsConsents } from "@/server/consents/ads";
import { deleteIntegration, getIntegration, saveIntegration } from "@/server/integrations";
import { getMetaAccess } from "@/server/meta-leads/settings";
import { getSavedSegments, segmentContactIds } from "@/server/segments/service";

/**
 * Públicos de Meta a partir de un segmento. Solo viaja quien dio permiso para
 * anuncios, y solo su teléfono y correo en SHA-256: ni nombre, ni presupuesto, ni
 * crédito. Se guarda cifrado qué se mandó para poder retirarlo.
 * https://developers.facebook.com/docs/marketing-api/audiences/guides/custom-audiences
 */
type Audience = { segmentId: string; name: string; audienceId: string; sent: AudienceKey[];
  /** Se mandaron sin que Meta confirmara: se reintentan y, si ya no deben estar, también se retiran. */
  unsure: AudienceKey[]; syncedAt: string | null; error: string | null };

export type AudienceView = { segmentId: string; name: string; sent: number; syncedAt: string | null; error: string | null };
export type AudiencesView = { ready: boolean; audiences: AudienceView[]; segments: { id: string; name: string; people: number; allowed: number }[] };

const BATCH = 5000;
const MAX_PEOPLE = 20_000;

async function read(organizationId: string): Promise<Audience[]> {
  const saved = (await getIntegration(organizationId, "meta_audiences"))?.credentials as { audiences?: Audience[] } | undefined;
  return Array.isArray(saved?.audiences) ? saved.audiences : [];
}

async function write(organizationId: string, audiences: Audience[]): Promise<void> {
  if (audiences.length === 0) await deleteIntegration(organizationId, "meta_audiences");
  else await saveIntegration(organizationId, "meta_audiences", { audiences });
}

/** Un cambio a la vez por negocio: todos leen y escriben la misma lista. */
const queues = new Map<string, Promise<unknown>>();
function exclusive<T>(organizationId: string, task: () => Promise<T>): Promise<T> {
  const next = (queues.get(organizationId) ?? Promise.resolve()).catch(() => undefined).then(task);
  queues.set(organizationId, next);
  void next.catch(() => undefined).finally(() => { if (queues.get(organizationId) === next) queues.delete(organizationId); });
  return next;
}

function explain(error: unknown): string {
  if (!(error instanceof MetaApiError)) return "Algo falló dentro del CRM. Se vuelve a intentar solo.";
  if (error.isAuthError) return "El token de Meta venció o fue revocado. Pega uno nuevo en la tarjeta de Meta Ads.";
  if (error.status === 0 || error.status >= 500) return "Meta no respondió. Se vuelve a intentar solo.";
  return `Meta no lo aceptó. Revisa que el token tenga ads_management y que tu cuenta publicitaria haya aceptado las condiciones de públicos personalizados. Meta dijo: ${error.message.slice(0, 160)}`;
}

/** Llaves de quienes están en el segmento, siguen en el CRM y dieron permiso. */
async function allowedKeys(organizationId: string, contactIds: string[], consents: Set<string>): Promise<AudienceKey[]> {
  const ids = contactIds.filter((id) => consents.has(id)).slice(0, MAX_PEOPLE);
  const C = schema.contact;
  const found: AudienceKey[] = [];
  for (let at = 0; at < ids.length; at += BATCH) {
    const rows = await getDb().select({ phone: C.phone, ficha: C.ficha }).from(C)
      .where(scoped(C.organizationId, organizationId, and(isNull(C.archivedAt), eq(C.isDraft, false), inArray(C.id, ids.slice(at, at + BATCH)))));
    for (const row of rows) {
      const key = audienceKey(row.phone, (row.ficha as Record<string, unknown> | null)?.email);
      if (key) found.push(key);
    }
  }
  return found;
}

export async function audiencesView(organizationId: string): Promise<AudiencesView> {
  const [access, audiences, saved, consents] = await Promise.all([getMetaAccess(organizationId), read(organizationId), getSavedSegments(organizationId), adsConsents(organizationId)]);
  const segments: AudiencesView["segments"] = [];
  for (const segment of saved) {
    if (!segment.id) continue;
    const ids = await segmentContactIds(organizationId, segment);
    segments.push({ id: segment.id, name: segment.name, people: ids.length, allowed: ids.filter((id) => consents.has(id)).length });
  }
  return { ready: Boolean(access), audiences: audiences.map(({ sent, segmentId, name, syncedAt, error }) => ({ segmentId, name, syncedAt, error, sent: sent.length })), segments };
}

const payload = (data: AudienceKey[]) => ({ payload: { schema: ["PHONE", "EMAIL"], data } });

async function push(token: string, audience: Audience, wanted: AudienceKey[], save: () => Promise<void>): Promise<void> {
  const { add } = audienceChanges(audience.sent, wanted);
  const { remove } = audienceChanges([...audience.sent, ...audience.unsure], wanted);
  const without = (list: AudienceKey[], batch: AudienceKey[]) => {
    const gone = new Set(batch.map((key) => key.join("|")));
    return list.filter((key) => !gone.has(key.join("|")));
  };
  // Primero salen los que ya no deben estar. Se anota cada lote: un corte no pierde la cuenta.
  for (let at = 0; at < remove.length; at += BATCH) {
    const batch = remove.slice(at, at + BATCH);
    await graphRequest(`${audience.audienceId}/users`, { method: "DELETE", token, body: payload(batch) });
    audience.sent = without(audience.sent, batch);
    audience.unsure = without(audience.unsure, batch);
    await save();
  }
  for (let at = 0; at < add.length; at += BATCH) {
    const batch = add.slice(at, at + BATCH);
    audience.unsure = [...without(audience.unsure, batch), ...batch];
    await save();
    try {
      await graphRequest(`${audience.audienceId}/users`, { method: "POST", token, body: payload(batch) });
    } catch (error) {
      if (error instanceof MetaApiError && error.status >= 400 && error.status < 500) audience.unsure = without(audience.unsure, batch);
      throw error;
    }
    audience.unsure = without(audience.unsure, batch);
    audience.sent = [...audience.sent, ...batch];
    await save();
  }
}

async function syncAll(organizationId: string): Promise<void> {
  const audiences = await read(organizationId);
  if (audiences.length === 0) return;
  const access = await getMetaAccess(organizationId);
  const [saved, consents] = await Promise.all([getSavedSegments(organizationId), adsConsents(organizationId)]);
  const save = () => write(organizationId, audiences);
  for (const audience of audiences) {
    try {
      if (!access) { audience.error = "Falta el token en la tarjeta de Meta Ads."; continue; }
      const segment = saved.find((item) => item.id === audience.segmentId);
      const wanted = segment ? await allowedKeys(organizationId, await segmentContactIds(organizationId, segment), consents) : [];
      await push(access.token, audience, wanted, save);
      audience.syncedAt = new Date().toISOString();
      audience.error = segment ? null : "El segmento se borró: el público quedó vacío. Quítalo o crea otro.";
    } catch (error) {
      console.error("[publicos-meta] no se pudo sincronizar:", error instanceof Error ? error.message : "error");
      audience.error = explain(error);
    }
  }
  await save();
}

/** Nunca lanza: el motivo queda en cada público. */
export async function syncAudiences(organizationId: string): Promise<void> {
  await exclusive(organizationId, () => syncAll(organizationId)).catch((error) => console.error("[publicos-meta] vuelta fallida:", error));
}

type Result = { ok: true } | { ok: false; status: number; message: string };

export async function createAudience(organizationId: string, segmentId: string): Promise<Result> {
  return exclusive(organizationId, async (): Promise<Result> => {
    const [access, audiences, saved] = await Promise.all([getMetaAccess(organizationId), read(organizationId), getSavedSegments(organizationId)]);
    if (!access) return { ok: false, status: 409, message: "Primero guarda el token y la cuenta en la tarjeta de Meta Ads." };
    const segment = saved.find((item) => item.id === segmentId);
    if (!segment) return { ok: false, status: 404, message: "Ese segmento ya no existe." };
    if (audiences.some((item) => item.segmentId === segmentId)) return { ok: false, status: 409, message: "Ese segmento ya tiene su público en Meta." };
    if ((await allowedKeys(organizationId, await segmentContactIds(organizationId, segment), await adsConsents(organizationId))).length === 0) {
      return { ok: false, status: 422, message: "Nadie de ese segmento ha dado permiso para anuncios todavía." };
    }
    try {
      const { id } = await graphRequest<{ id: string }>(`${access.adAccountId}/customaudiences`, {
        method: "POST", token: access.token,
        body: { name: `CRM: ${segment.name}`.slice(0, 50), description: "Se actualiza solo desde el CRM.", subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY" },
      });
      if (!id) throw new MetaApiError("Respuesta sin identificador", { status: 502 });
      await write(organizationId, [...audiences, { segmentId, name: segment.name, audienceId: id, sent: [], unsure: [], syncedAt: null, error: null }]);
    } catch (error) {
      return { ok: false, status: 502, message: explain(error) };
    }
    await syncAll(organizationId);
    return { ok: true };
  });
}

/** Borra el público también en Meta. Si Meta no lo confirma, se conserva para reintentar. */
export async function removeAudience(organizationId: string, segmentId: string): Promise<Result> {
  return exclusive(organizationId, async (): Promise<Result> => {
    const audiences = await read(organizationId);
    const target = audiences.find((item) => item.segmentId === segmentId);
    if (!target) return { ok: true };
    const access = await getMetaAccess(organizationId);
    if (!access) return { ok: false, status: 409, message: "Sin el token de Meta Ads no se puede borrar de Meta. Guárdalo y vuelve a intentar." };
    try {
      await graphRequest(target.audienceId, { method: "DELETE", token: access.token });
    } catch (error) {
      return { ok: false, status: 502, message: explain(error) };
    }
    await write(organizationId, audiences.filter((item) => item !== target));
    return { ok: true };
  });
}
