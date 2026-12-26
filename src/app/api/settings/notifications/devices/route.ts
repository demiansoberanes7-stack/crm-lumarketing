import { withAdmin } from "@/lib/api";
import { withPush } from "@/server/notifications/push-http";
import { pushAdmin } from "@/server/notifications/push";

export const dynamic = "force-dynamic";

export const GET = withPush(withAdmin(async (session) => Response.json(await pushAdmin(session.organizationId))));
