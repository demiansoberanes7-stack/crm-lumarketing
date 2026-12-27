import { apiError, withOwner } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { featureOn } from "@/server/features";
import { SaasError } from "./service";

/** Solo quien opera la instancia. Apagado o sin permiso, no revela que existe. */
export function withOperator<Args extends unknown[]>(handler: (session: SessionContext, ...args: Args) => Promise<Response>) {
  return withOwner<Args>(async (session, ...args) => {
    if (!featureOn("saas") || !(await isInstanceOwner(session.userId))) return apiError(404, "not_found", "No disponible");
    try {
      return await handler(session, ...args);
    } catch (error) {
      if (error instanceof SaasError) return apiError(error.status, error.code, error.message);
      throw error;
    }
  });
}
