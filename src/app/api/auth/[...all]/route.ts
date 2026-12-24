import { apiError } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { isPublicAuthRoute } from "@/server/auth/public-routes";

export const dynamic = "force-dynamic";

async function handle(req: Request): Promise<Response> {
  if (!isPublicAuthRoute(req.url)) return apiError(404, "not_found", "Ruta no disponible");
  return getAuth().handler(req);
}

export { handle as GET, handle as POST };
