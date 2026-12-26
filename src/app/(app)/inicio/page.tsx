import { eq } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { getBusinessSettings } from "@/server/business-settings";
import { canManageTeam } from "@/lib/auth/team-roles";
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
  return (
    <InicioClient
      canTeach={canManageTeam(session.role)}
      displayName={settings.companyName || org?.name || "Zorro Tech"}
    />
  );
}
