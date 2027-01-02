import { withAuth } from "@/lib/api";
import { featureOn } from "@/server/features";
import { listPending } from "@/server/inicio/pending";
import { taskStreak } from "@/server/inicio/streak";

export const dynamic = "force-dynamic";

/** Lo que espera a la persona hoy. Un asesor recibe solo lo suyo. */
export const GET = withAuth(async (session) => {
  const [items, streak] = await Promise.all([
    listPending(session),
    // Un adorno nunca deja sin pendientes a nadie.
    featureOn("efectos") ? taskStreak(session).catch(() => 0) : 0,
  ]);
  return Response.json({ items, streak });
});
