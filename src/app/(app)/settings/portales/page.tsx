import { eq } from "drizzle-orm";
import { AdvisorPortalsClient } from "@/components/settings/advisor-portals-client";
import { requireSession } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function AdvisorPortalsPage() {
  const session = await requireSession();
  const [organization] = await getDb().select({ slug: schema.organization.slug })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1);
  return <AdvisorPortalsClient organizationSlug={organization?.slug ?? ""} />;
}
