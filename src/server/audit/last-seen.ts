import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { currentSessionId } from "@/lib/auth/session";
import { auditEnabled } from "./flag";

const EVERY_MS = 10 * 60_000;
const seen = new Map<string, number>();

/** Better Auth solo toca la sesión una vez al día; aquí, a lo más cada diez minutos. */
export function touchSession(): void {
  if (!auditEnabled()) return;
  void (async () => {
    const id = await currentSessionId();
    const now = Date.now();
    if (!id || now - (seen.get(id) ?? 0) < EVERY_MS) return;
    if (seen.size > 5_000) seen.clear();
    seen.set(id, now);
    await getDb().update(schema.session).set({ updatedAt: new Date() }).where(eq(schema.session.id, id));
  })().catch(() => undefined);
}
