import { providerFetch } from "@/server/providers/fetch";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { getEnv } from "@/lib/env";
import { classifyGoogleError, failureText, GOOGLE_SERVICES, isGoogleService, missingScopes, type GoogleConnectionView, type GoogleFailure, type GoogleService, type GoogleServiceView } from "@/lib/google-services";
import { resolveGoogleApp } from "@/server/agenda/google-app";
import { SERVICE_ACCOUNT_CLIENT, serviceAccountToken, type ServiceAccountKey } from "./service-account";

const c = schema.googleConnection;
const l = schema.googleServiceLink;
type Row = typeof c.$inferSelect;
const isFile = (row: Pick<Row, "clientId">) => row.clientId === SERVICE_ACCOUNT_CLIENT;

export class GoogleError extends Error {
  constructor(readonly code: GoogleFailure, file = false) { super(failureText(code, file)); this.name = "GoogleError"; }
}

/**
 * El negocio y la conexión van DENTRO de lo cifrado: una clave copiada de otra
 * fila abre, pero no corresponde, y se rechaza.
 */
function seal(row: { id: string; organizationId: string }, token: string): string {
  const { cipher, iv, tag } = encryptSecret(JSON.stringify([row.organizationId, row.id, token]));
  return `v1.${cipher}.${iv}.${tag}`;
}
function unseal(row: { id: string; organizationId: string }, sealed: string | null): string | null {
  const [version, cipher, iv, tag] = (sealed ?? "").split(".");
  if (version !== "v1" || !cipher || !iv || !tag) return null;
  try {
    const [organizationId, id, token] = JSON.parse(decryptSecret({ cipher, iv, tag })) as string[];
    return organizationId === row.organizationId && id === row.id ? token ?? null : null;
  } catch { return null; }
}

const find = async (organizationId: string, id: string, db: Pick<ReturnType<typeof getDb>, "select"> = getDb()): Promise<Row | undefined> =>
  (await db.select().from(c).where(scoped(c.organizationId, organizationId, eq(c.id, id))).limit(1))[0];

export async function connectionServices(organizationId: string, connectionId: string): Promise<GoogleService[]> {
  return (await getDb().select({ service: l.service }).from(l).where(scoped(l.organizationId, organizationId, eq(l.connectionId, connectionId)))).map((row) => row.service).filter(isGoogleService);
}
/** Solo cuentas de Google: un archivo JSON no puede dar permisos por el botón. */
export const connectionById = async (organizationId: string, id: string) => {
  const row = await find(organizationId, id);
  return row && !isFile(row) ? { id: row.id, email: row.email, status: row.status, scopes: row.scopes } : null;
};

/** Guarda lo que autorizó Google. Si no mandó clave nueva, se conserva la anterior, pero solo si alcanza para lo pedido. */
export async function saveConnection(input: {
  organizationId: string; userId: string; clientId: string; sub: string; email: string; scopes: string; refreshToken: string | null; accessToken: string; expiresIn: number; service: GoogleService;
}): Promise<string> {
  if (missingScopes(input.scopes, input.service).length) throw new GoogleError("scope");
  return getDb().transaction(async (tx) => {
    const [known] = await tx.select().from(c).where(scoped(c.organizationId, input.organizationId, eq(c.googleSub, input.sub))).for("update").limit(1);
    const id = known?.id ?? newId("googleConnection");
    const key = { id, organizationId: input.organizationId };
    const kept = known && known.clientId === input.clientId && input.scopes.split(/\s+/).every((scope) => known.scopes.split(/\s+/).includes(scope)) ? unseal(key, known.refreshToken) : null;
    const refresh = input.refreshToken ?? kept;
    if (!refresh) throw new GoogleError("needs_reauth");
    const values = {
      email: input.email, clientId: input.clientId, scopes: input.scopes, refreshToken: seal(key, refresh), accessToken: seal(key, input.accessToken),
      accessExpiresAt: new Date(Date.now() + input.expiresIn * 1000), status: "connected" as const, lastError: null, updatedAt: new Date(),
    };
    if (known) await tx.update(c).set(values).where(scoped(c.organizationId, input.organizationId, eq(c.id, id)));
    else await tx.insert(c).values({ ...key, googleSub: input.sub, createdBy: input.userId, ...values });
    await linkService(tx, input.organizationId, input.service, id);
    return id;
  });
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
async function linkService(tx: Tx, organizationId: string, service: GoogleService, id: string): Promise<void> {
  // Con otra cuenta, el recurso elegido antes ya no aplica.
  await tx.insert(l).values({ organizationId, service, connectionId: id })
    .onConflictDoUpdate({ target: [l.organizationId, l.service], set: {
      resourceId: sql`case when ${l.connectionId} = ${id} then ${l.resourceId} end`, resourceName: sql`case when ${l.connectionId} = ${id} then ${l.resourceName} end`,
      connectionId: id, updatedAt: new Date() } });
  // Un archivo que ya no se usa no se ofrece en ninguna lista: su clave no debe quedarse guardada.
  await tx.delete(c).where(scoped(c.organizationId, organizationId, and(eq(c.clientId, SERVICE_ACCOUNT_CLIENT),
    notInArray(c.id, tx.select({ id: l.connectionId }).from(l).where(scoped(l.organizationId, organizationId))))));
}

/** Analytics con el JSON de una cuenta de servicio. La clave ocupa el lugar del permiso de renovación, igual de cifrada. */
export async function connectServiceAccount(input: { organizationId: string; userId: string; key: ServiceAccountKey }): Promise<void> {
  const scopes = GOOGLE_SERVICES.analytics.scopes.join(" ");
  const answer = await serviceAccountToken(input.key, scopes);
  if ("failure" in answer) throw new GoogleError(answer.failure, true);
  await getDb().transaction(async (tx) => {
    const googleSub = `sa:${input.key.client_email}`;
    const [known] = await tx.select({ id: c.id }).from(c).where(scoped(c.organizationId, input.organizationId, eq(c.googleSub, googleSub))).for("update").limit(1);
    const key = { id: known?.id ?? newId("googleConnection"), organizationId: input.organizationId };
    const values = {
      email: input.key.client_email, clientId: SERVICE_ACCOUNT_CLIENT, scopes, refreshToken: seal(key, JSON.stringify(input.key)), accessToken: seal(key, answer.token),
      accessExpiresAt: new Date(Date.now() + answer.expiresIn * 1000), status: "connected" as const, lastError: null, updatedAt: new Date(),
    };
    if (known) await tx.update(c).set(values).where(scoped(c.organizationId, input.organizationId, eq(c.id, key.id)));
    else await tx.insert(c).values({ ...key, googleSub, createdBy: input.userId, ...values });
    await linkService(tx, input.organizationId, "analytics", key.id);
  });
}

export async function overview(organizationId: string): Promise<{ connections: GoogleConnectionView[]; services: GoogleServiceView[] }> {
  const db = getDb();
  const [connections, links] = await Promise.all([
    db.select().from(c).where(scoped(c.organizationId, organizationId)).orderBy(c.createdAt),
    db.select().from(l).where(scoped(l.organizationId, organizationId)),
  ]);
  const services = links.flatMap((row): GoogleServiceView[] => {
    const owner = connections.find((item) => item.id === row.connectionId);
    return isGoogleService(row.service) && owner ? [{ service: row.service, connectionId: row.connectionId, resourceId: row.resourceId, resourceName: row.resourceName, lastSyncAt: row.lastSyncAt?.toISOString() ?? null, permission: !missingScopes(owner.scopes, row.service).length }] : [];
  });
  return {
    connections: connections.map((row) => ({ id: row.id, email: row.email, status: row.status, file: isFile(row), message: row.lastError ? failureText(row.lastError as GoogleFailure, isFile(row)) ?? null : null, services: services.filter((item) => item.connectionId === row.id).map((item) => item.service) })),
    services,
  };
}

export async function serviceLink(organizationId: string, service: GoogleService) {
  const [row] = await getDb().select({ connectionId: l.connectionId, resourceId: l.resourceId, clientId: c.clientId }).from(l)
    .innerJoin(c, and(eq(c.id, l.connectionId), eq(c.organizationId, l.organizationId))).where(scoped(l.organizationId, organizationId, eq(l.service, service))).limit(1);
  return row ? { connectionId: row.connectionId, resourceId: row.resourceId, file: isFile(row) } : null;
}
export async function chooseResource(organizationId: string, service: GoogleService, connectionId: string, resource: { id: string; name: string }): Promise<void> {
  await getDb().update(l).set({ resourceId: resource.id, resourceName: resource.name.slice(0, 500), updatedAt: new Date() })
    .where(scoped(l.organizationId, organizationId, and(eq(l.service, service), eq(l.connectionId, connectionId))));
}
export async function markSynced(organizationId: string, service: GoogleService): Promise<void> {
  await getDb().update(l).set({ lastSyncAt: new Date() }).where(scoped(l.organizationId, organizationId, eq(l.service, service)));
}

const TIMEOUT_MS = 10_000;
const MARGIN_MS = 2 * 60_000;

/**
 * Permiso vigente. Si hay que renovarlo, la fila queda tomada en la base: dos
 * procesos a la vez piden uno solo a Google y el segundo usa el del primero.
 */
export async function accessToken(organizationId: string, connectionId: string, service: GoogleService, stale?: string): Promise<string> {
  const usable = (row: Row) => {
    if (row.status === "needs_reauth" || row.status === "revoked") throw new GoogleError("needs_reauth", isFile(row));
    if (missingScopes(row.scopes, service).length) throw new GoogleError("scope");
    const token = row.accessExpiresAt && row.accessExpiresAt.getTime() > Date.now() + MARGIN_MS ? unseal(row, row.accessToken) : null;
    return token && token !== stale ? token : null;
  };
  const first = await find(organizationId, connectionId);
  if (!first) throw new GoogleError("needs_reauth");
  const ready = usable(first);
  if (ready) return ready;
  const file = isFile(first);
  const app = file ? null : await resolveGoogleApp(organizationId);
  if (!file && (!app || app.clientId !== first.clientId)) { await fail(organizationId, connectionId, app ? "needs_reauth" : "config"); throw new GoogleError(app ? "needs_reauth" : "config"); }

  const result = await getDb().transaction(async (tx): Promise<{ token: string } | { failure: GoogleFailure }> => {
    const [row] = await tx.select().from(c).where(scoped(c.organizationId, organizationId, eq(c.id, connectionId))).for("update").limit(1);
    if (!row) return { failure: "needs_reauth" };
    const renewed = usable(row);
    if (renewed) return { token: renewed };
    const refresh = unseal(row, row.refreshToken);
    if (!refresh) return { failure: "needs_reauth" };
    const answer = app ? await refreshOnce(app, refresh) : await serviceAccountToken(JSON.parse(refresh) as ServiceAccountKey, row.scopes);
    if ("failure" in answer) return answer;
    await tx.update(c).set({ accessToken: seal(row, answer.token), accessExpiresAt: new Date(Date.now() + answer.expiresIn * 1000), ...("refreshToken" in answer && typeof answer.refreshToken === "string" ? { refreshToken: seal(row, answer.refreshToken) } : {}), status: "connected", lastError: null, updatedAt: new Date() })
      .where(scoped(c.organizationId, organizationId, eq(c.id, connectionId)));
    return { token: answer.token };
  });
  if ("token" in result) return result.token;
  await fail(organizationId, connectionId, result.failure);
  throw new GoogleError(result.failure, file);
}

async function refreshOnce(app: { clientId: string; clientSecret: string }, refresh: string): Promise<{ token: string; expiresIn: number; refreshToken?: string } | { failure: GoogleFailure }> {
  const response = await providerFetch("google_oauth", `${getEnv().GOOGLE_OAUTH_BASE_URL}/token`, {
    method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, refresh_token: refresh, grant_type: "refresh_token" }).toString(),
  }).catch(() => null);
  if (!response) return { failure: "temporary" };
  const data = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number; refresh_token?: string; error?: string } | null;
  if (response.ok && data?.access_token) return { token: data.access_token, expiresIn: data.expires_in ?? 3600, refreshToken: data.refresh_token };
  return { failure: classifyGoogleError(response.status, data) };
}

/** Un tropiezo pasajero no cambia el estado; un permiso retirado sí, y deja de intentarse. */
async function fail(organizationId: string, id: string, failure: GoogleFailure): Promise<void> {
  if (failure === "temporary" || failure === "quota") return;
  await getDb().update(c).set({ status: failure === "needs_reauth" ? "needs_reauth" : "error", lastError: failure, updatedAt: new Date() }).where(scoped(c.organizationId, organizationId, eq(c.id, id)));
}

/** Quita un servicio. Al quitar el último de una cuenta se borran sus claves y se revoca en Google. */
export async function disconnect(organizationId: string, service: GoogleService): Promise<boolean> {
  const link = await serviceLink(organizationId, service);
  if (!link) return false;
  const db = getDb();
  await db.delete(l).where(scoped(l.organizationId, organizationId, eq(l.service, service)));
  if ((await connectionServices(organizationId, link.connectionId)).length) return true;
  const row = await find(organizationId, link.connectionId);
  if (!row) return true;
  // Un archivo JSON no tiene permiso que revocar: su clave se borra en Google Cloud.
  const refresh = isFile(row) ? null : unseal(row, row.refreshToken);
  await db.delete(c).where(scoped(c.organizationId, organizationId, eq(c.id, row.id)));
  // Google revoca por cuenta y app, no por clave: si esa cuenta la usa Calendar u
  // otro negocio, revocar los tumbaría. Sin `scoped()` a propósito: solo sale un sí o un no.
  const [[other], [calendar]] = await Promise.all([
    db.select({ id: c.id }).from(c).where(and(eq(c.googleSub, row.googleSub), eq(c.clientId, row.clientId))).limit(1),
    db.select({ id: schema.googleCredentials.id }).from(schema.googleCredentials).where(eq(schema.googleCredentials.clientId, row.clientId)).limit(1),
  ]);
  if (refresh && !other && !calendar) {
    await providerFetch("google_oauth", `${getEnv().GOOGLE_OAUTH_BASE_URL}/revoke`, { method: "POST", signal: AbortSignal.timeout(5_000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refresh }).toString() }).catch(() => undefined);
  }
  return true;
}

