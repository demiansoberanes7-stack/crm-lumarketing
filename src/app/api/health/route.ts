import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { APP_VERSION, resolveBuildCommit } from "@/lib/version";
import { getEnv } from "@/lib/env";
import { getSessionOrNull } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { stoppedWorkers } from "@/server/worker-health";

export const dynamic = "force-dynamic";

/** Versión y configuración solo para quien opera la instancia; un fallo aquí no altera el aviso de salud. */
async function details(req: Request): Promise<Record<string, unknown>> {
  if (!req.headers.get("cookie")?.includes("session_token")) return {};
  try {
    const session = await getSessionOrNull();
    if (!session || !(await isInstanceOwner(session.userId))) return {};
    const commit = resolveBuildCommit();
    return {
      version: APP_VERSION,
      builtAt: process.env.BUILD_TIME,
      metaSignature: getEnv().REQUIRE_META_SIGNATURE && Boolean(getEnv().META_APP_SECRET),
      ...(!getEnv().META_APP_SECRET
        ? { warning: "META_APP_SECRET no está configurado; las firmas de Meta se aceptan sin verificar" }
        : {}),
      ...(commit ? { commit } : {}),
    };
  } catch {
    return {};
  }
}

export async function GET(req: Request) {
  try {
    await getDb().execute(sql`select 1`);
    // Una tarea detenida se informa pero sigue siendo 200: Docker y el hosting
    // leen el código, y sacar de línea la app entera por el correo sería peor.
    const stopped = stoppedWorkers();
    return Response.json({
      ok: true,
      workers: { ok: stopped.length === 0, stopped },
      ...(await details(req)),
    });
  } catch {
    return Response.json(
      { ok: false, error: { code: "db_unavailable", message: "Base de datos no disponible" } },
      { status: 503 }
    );
  }
}
