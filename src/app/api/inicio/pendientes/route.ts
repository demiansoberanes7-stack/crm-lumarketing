import { withAuth } from "@/lib/api";
import { listPending } from "@/server/inicio/pending";

export const dynamic = "force-dynamic";

/** Lo que espera a la persona hoy. Un asesor recibe solo lo suyo. */
export const GET = withAuth(async (session) => Response.json({ items: await listPending(session) }));
