import { and, desc, eq, gt, isNull, max, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { advertisedScopes, disconnectClient, hash, mcpResourceUrl, PERSONAL_TOKEN_PREFIX, randomSecret, scopesForRole, type CrmScope } from "@/server/mcp/oauth";

/** Los asistentes de IA que una persona conectó a su cuenta, y sus tokens personales. */
type Owner = { userId: string; organizationId: string; role: string };

const MAX_TOKENS = 10;
const T = schema.mcpPersonalToken;
const alive = () => and(isNull(T.revokedAt), or(isNull(T.expiresAt), gt(T.expiresAt, new Date())));
const mine = (owner: Owner) => scoped(T.organizationId, owner.organizationId, eq(T.userId, owner.userId));

/** Permisos que esta persona puede dar hoy: por su rol y por lo que esté encendido. */
export const grantableScopes = (owner: Owner): CrmScope[] => scopesForRole(advertisedScopes(), owner.role) as CrmScope[];

export async function listAssistantAccess(owner: Owner) {
  const R = schema.mcpRefreshToken;
  const db = getDb();
  const [tokens, connections] = await Promise.all([
    db.select({ id: T.id, name: T.name, prefix: T.tokenPrefix, scopes: T.scopes, expiresAt: T.expiresAt, lastUsedAt: T.lastUsedAt, createdAt: T.createdAt })
      .from(T).where(and(mine(owner), alive())).orderBy(desc(T.createdAt)),
    db.select({ clientId: R.clientId, name: max(R.clientName), scopes: max(R.scopes), lastUsedAt: max(R.createdAt) })
      .from(R)
      .where(scoped(R.organizationId, owner.organizationId, eq(R.userId, owner.userId), isNull(R.usedAt), gt(R.expiresAt, new Date())))
      .groupBy(R.clientId),
  ]);
  const list = (scopes: string | null) => (scopes ?? "").split(" ").filter(Boolean);
  return {
    url: mcpResourceUrl(),
    scopes: grantableScopes(owner),
    tokens: tokens.map((row) => ({ ...row, scopes: list(row.scopes) })),
    connections: connections.map((row) => ({ ...row, name: row.name ?? row.clientId, scopes: list(row.scopes) })),
  };
}

/** El token en claro sale de aquí una sola vez; la base guarda su huella. */
export async function createPersonalToken(
  owner: Owner,
  input: { name: string; scopes: CrmScope[]; expiresInDays: number | null }
): Promise<{ token: string } | { error: string }> {
  const allowed = grantableScopes(owner);
  if (input.scopes.some((scope) => !allowed.includes(scope))) return { error: "Tu cuenta no puede dar ese permiso." };
  const db = getDb();
  const token = `${PERSONAL_TOKEN_PREFIX}${randomSecret()}`;
  return db.transaction(async (tx) => {
    // El candado sobre la persona evita pasarse del tope con dos clics a la vez.
    await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, owner.userId)).for("update");
    const current = await tx.select({ id: T.id }).from(T).where(and(mine(owner), alive()));
    if (current.length >= MAX_TOKENS) return { error: `Ya tienes ${MAX_TOKENS} tokens. Revoca uno que no uses.` };
    await tx.insert(T).values({
      id: newId("mcpPersonalToken"),
      organizationId: owner.organizationId,
      userId: owner.userId,
      name: input.name,
      tokenHash: hash(token),
      tokenPrefix: token.slice(0, PERSONAL_TOKEN_PREFIX.length + 4),
      scopes: input.scopes.join(" "),
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
    });
    return { token };
  });
}

export async function revokePersonalToken(owner: Owner, id: string): Promise<boolean> {
  const rows = await getDb().update(T).set({ revokedAt: new Date() })
    .where(and(mine(owner), eq(T.id, id), isNull(T.revokedAt)))
    .returning({ id: T.id });
  return rows.length > 0;
}

export const disconnectAssistant = (owner: Owner, clientId: string) => disconnectClient(owner, clientId);
