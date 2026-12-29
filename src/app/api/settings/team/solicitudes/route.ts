import { withAdmin } from "@/lib/api";
import { pendingApplications } from "@/server/catalog/advisor-applications";

export const dynamic = "force-dynamic";

/** Quienes pidieron ser asesores y nadie ha revisado. Solo administración. */
export const GET = withAdmin(async (session) => Response.json({ applications: await pendingApplications(session.organizationId) }));
