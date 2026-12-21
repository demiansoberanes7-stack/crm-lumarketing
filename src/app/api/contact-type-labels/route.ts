import { withAuth } from "@/lib/api";
import { getBusinessSettings } from "@/server/business-settings";

export const dynamic = "force-dynamic";

/** Read-only, tenant-scoped labels shown anywhere contacts are classified. */
export const GET = withAuth(async (session) => {
  const settings = await getBusinessSettings(session.organizationId);
  return Response.json({ labels: settings.contactTypeLabels }, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
});
