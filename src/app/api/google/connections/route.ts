import { withOwner } from "@/lib/api";
import { overview } from "@/server/google/connections";

export const dynamic = "force-dynamic";

export const GET = withOwner(async (session) => Response.json(await overview(session.organizationId)));
