import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

type Db = ReturnType<typeof getDb>;
type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Corta los accesos que una persona dejó abiertos fuera del navegador: las
 * claves de WordPress, los asistentes de IA y los celulares que reciben avisos. Va junto a todo cambio
 * de contraseña; quien la cambia porque se la robaron espera que nadie siga
 * dentro. Cruza negocios a propósito: la contraseña es de la persona.
 */
export async function revokeExternalAccess(userId: string, db: Executor = getDb()): Promise<number> {
  const connect = await db
    .update(schema.connectUserToken)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.connectUserToken.userId, userId), isNull(schema.connectUserToken.revokedAt)))
    .returning({ id: schema.connectUserToken.id });
  const tokens = await db
    .delete(schema.mcpAccessToken)
    .where(eq(schema.mcpAccessToken.userId, userId))
    .returning({ id: schema.mcpAccessToken.id });
  const codes = await db
    .delete(schema.mcpAuthorizationCode)
    .where(eq(schema.mcpAuthorizationCode.userId, userId))
    .returning({ id: schema.mcpAuthorizationCode.id });
  await db.delete(schema.mcpRefreshToken).where(eq(schema.mcpRefreshToken.userId, userId));
  await db.update(schema.mcpPersonalToken).set({ revokedAt: new Date() })
    .where(and(eq(schema.mcpPersonalToken.userId, userId), isNull(schema.mcpPersonalToken.revokedAt)));
  await db.delete(schema.pushDevice).where(eq(schema.pushDevice.userId, userId));
  return connect.length + tokens.length + codes.length;
}
