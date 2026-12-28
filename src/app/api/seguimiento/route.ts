import { withAuth } from "@/lib/api";
import { listFollowUps } from "@/server/outcomes/service";

export const dynamic = "force-dynamic";

/** Citas y tareas vencidas que esperan que esta persona diga en qué terminaron. */
export const GET = withAuth(async (session) => Response.json(await listFollowUps(session)));
