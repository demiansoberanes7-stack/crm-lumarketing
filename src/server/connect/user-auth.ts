import { isSuspended } from "@/server/saas/access";
import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { apiError } from "@/lib/api";
import { authenticateApiKey, checkConnectRateLimit, hashSecret, type ConnectAuth } from "@/server/connect/auth";
import {
  CONNECT_USER_TOKEN_HEADER,
  CONNECT_USER_TOKEN_PREFIX,
  CONNECT_USER_TOKEN_TTL_MS,
} from "@/lib/connect/contract";

export type ConnectUserScope = "admin" | "advisor";

export type ConnectUserAuth = {
  userId: string;
  organizationId: string;
  integrationId: string;
  role: string;
  scope: ConnectUserScope;
  name: string;
  email: string;
  expiresAt: Date;
};

/** Emite un token opaco de un solo usuario, revocando los anteriores del mismo par. */
export async function createConnectUserToken(input: {
  organizationId: string;
  integrationId: string;
  userId: string;
}): Promise<{ token: string; expiresAt: Date } | null> {
  const db = getDb();
  const integration = await db
    .select({ id: schema.connectIntegration.id })
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        input.organizationId,
        eq(schema.connectIntegration.id, input.integrationId),
        eq(schema.connectIntegration.status, "activa")
      )
    )
    .limit(1);
  if (!integration[0]) return null;

  const membership = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(
      scoped(
        schema.member.organizationId,
        input.organizationId,
        eq(schema.member.userId, input.userId)
      )
    )
    .limit(1);
  if (!membership[0]) return null;

  await revokeConnectUserToken(input);

  const token = `${CONNECT_USER_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + CONNECT_USER_TOKEN_TTL_MS);
  await db.insert(schema.connectUserToken).values({
    id: newId("connectUserToken"),
    organizationId: input.organizationId,
    integrationId: input.integrationId,
    userId: input.userId,
    tokenHash: hashSecret(token),
    expiresAt,
  });
  return { token, expiresAt };
}

/** Valida el token contra la integración y la membresía vigente del usuario. */
export async function authenticateConnectUserToken(
  token: string | null,
  integrationId?: string
): Promise<ConnectUserAuth | null> {
  if (!token || !token.startsWith(CONNECT_USER_TOKEN_PREFIX)) return null;
  const secret = token.slice(CONNECT_USER_TOKEN_PREFIX.length);
  if (secret.length < 32 || secret.length > 128) return null;

  const db = getDb();
  const rows = await db
    .select()
    .from(schema.connectUserToken)
    .where(
      and(
        eq(schema.connectUserToken.tokenHash, hashSecret(token)),
        isNull(schema.connectUserToken.revokedAt),
        gt(schema.connectUserToken.expiresAt, new Date()),
        integrationId ? eq(schema.connectUserToken.integrationId, integrationId) : undefined
      )
    )
    .limit(1);
  const row = rows[0];
  if (!row || await isSuspended(row.organizationId)) return null;

  const [integrationRows, memberRows, userRows] = await Promise.all([
    db
      .select({ id: schema.connectIntegration.id, status: schema.connectIntegration.status })
      .from(schema.connectIntegration)
      .where(
        scoped(
          schema.connectIntegration.organizationId,
          row.organizationId,
          eq(schema.connectIntegration.id, row.integrationId)
        )
      )
      .limit(1),
    db
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(
        scoped(
          schema.member.organizationId,
          row.organizationId,
          eq(schema.member.userId, row.userId)
        )
      )
      .limit(1),
    db
      .select({ name: schema.user.name, email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, row.userId))
      .limit(1),
  ]);
  const integration = integrationRows[0];
  const member = memberRows[0];
  const user = userRows[0];
  if (!integration || integration.status !== "activa" || !member || !user) return null;

  await db
    .update(schema.connectUserToken)
    .set({ lastUsedAt: new Date() })
    .where(eq(schema.connectUserToken.id, row.id));

  return {
    userId: row.userId,
    organizationId: row.organizationId,
    integrationId: row.integrationId,
    role: member.role,
    scope: member.role === "owner" || member.role === "admin" ? "admin" : "advisor",
    name: user.name,
    email: user.email,
    expiresAt: row.expiresAt,
  };
}

export async function revokeConnectUserToken(input: {
  organizationId: string;
  integrationId: string;
  userId: string;
}): Promise<void> {
  await getDb()
    .update(schema.connectUserToken)
    .set({ revokedAt: new Date() })
    .where(
      scoped(
        schema.connectUserToken.organizationId,
        input.organizationId,
        eq(schema.connectUserToken.integrationId, input.integrationId),
        eq(schema.connectUserToken.userId, input.userId),
        isNull(schema.connectUserToken.revokedAt)
      )
    );
}

/** Exige API Key de integración y token de usuario del CRM en la misma organización. */
export async function authorizeConnectUserRequest(req: Request): Promise<
  | { auth: ConnectAuth; user: ConnectUserAuth }
  | Response
> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  const auth = await authenticateApiKey(
    req.headers.get("x-api-key"),
    req.headers.get("x-api-secret")
  );
  if (!auth) {
    return apiError(401, "invalid_credentials", "API Key inválida, revocada o expirada");
  }
  const user = await authenticateConnectUserToken(
    req.headers.get(CONNECT_USER_TOKEN_HEADER.toLowerCase()),
    auth.integrationId
  );
  if (!user || user.organizationId !== auth.organizationId) {
    return apiError(401, "invalid_user_session", "Sesión de usuario inválida, revocada o expirada");
  }
  return { auth, user };
}

export async function logConnectAudit(input: {
  organizationId: string;
  integrationId: string;
  method: string;
  endpoint: string;
  statusCode: number;
  detail?: string;
}): Promise<void> {
  await getDb().insert(schema.connectAudit).values({
    id: newId("connectAudit"),
    organizationId: input.organizationId,
    integrationId: input.integrationId,
    method: input.method,
    endpoint: input.endpoint,
    statusCode: input.statusCode,
    durationMs: 0,
    detail: (input.detail ?? "").slice(0, 200),
  });
}
