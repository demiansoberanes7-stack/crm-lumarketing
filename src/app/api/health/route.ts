import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { APP_VERSION, resolveBuildCommit } from "@/lib/version";
import { getEnv } from "@/lib/env";
import { stoppedWorkers } from "@/server/worker-health";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    const commit = resolveBuildCommit();
    // Una tarea detenida se informa pero sigue siendo 200: Docker y el hosting
    // leen el código, y sacar de línea la app entera por el correo sería peor.
    const stopped = stoppedWorkers();
    return Response.json({
      ok: true,
      version: APP_VERSION,
      builtAt: process.env.BUILD_TIME,
      workers: { ok: stopped.length === 0, stopped },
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
}
