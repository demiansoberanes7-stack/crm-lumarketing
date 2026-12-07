import { eq } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { getBusinessSettings } from "@/server/business-settings";
import { InicioClient } from "@/components/inicio/inicio-client";

export const dynamic = "force-dynamic";

export default async function InicioPage() {
  const session = await requireSession();
  const [settings, org] = await Promise.all([
    getBusinessSettings(session.organizationId),
    (async () => {
      const db = getDb();
      const rows = await db
        .select({ name: schema.organization.name })
        .from(schema.organization)
        .where(eq(schema.organization.id, session.organizationId))
        .limit(1);
      return rows[0] ?? null;
    })(),
  ]);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
  return (
    <InicioClient
      greeting={greeting}
      displayName={settings.companyName || org?.name || "Zorro Tech"}
    />
  );
}
