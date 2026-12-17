import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { APP_VERSION, resolveBuildCommit } from "@/lib/version";
import { getEnv } from "@/lib/env";
import { withHttpObservation } from "@/server/observability/metrics";

export const dynamic = "force-dynamic";

export const GET = withHttpObservation(async (_req: Request) => {
  try {
    await getDb().execute(sql`select 1`);
    const commit = resolveBuildCommit();
    return Response.json({
      ok: true,
      version: APP_VERSION,
      metaSignature: getEnv().REQUIRE_META_SIGNATURE && Boolean(getEnv().META_APP_SECRET),
      ...(!getEnv().META_APP_SECRET
        ? { warning: "META_APP_SECRET no está configurado; las firmas de Meta se aceptan sin verificar" }
        : {}),
      ...(commit ? { commit } : {}),
    });
  } catch {
    return Response.json(
      { ok: false, error: { code: "db_unavailable", message: "Base de datos no disponible" } },
      { status: 503 }
    );
  }
});
