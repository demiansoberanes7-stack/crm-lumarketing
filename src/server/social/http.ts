import { apiError, withPermission } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { featureOn } from "@/server/features";
import { SocialError } from "./service";

const CODES = { 403: "forbidden", 404: "not_found", 409: "conflict", 422: "invalid_post", 502: "meta_error" } as const;

/** Con el módulo apagado la dirección no existe, ni siquiera para quien no entró. */
export function socialRoute<Args extends unknown[]>(handler: (session: SessionContext, ...args: Args) => Promise<unknown>) {
  const route = withPermission<Args>("catalog:access", async (session, ...args) => {
    try {
      const result = await handler(session, ...args);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (error) {
      if (error instanceof SocialError) return apiError(error.status, CODES[error.status], error.message);
      throw error;
    }
  });
  return async (...args: Args): Promise<Response> => featureOn("ads") ? route(...args) : new Response(null, { status: 404 });
}
