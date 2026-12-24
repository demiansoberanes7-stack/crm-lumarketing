import { apiError } from "@/lib/api";
import { NotificationRuleError } from "./admin";
import { notificationsDisabledResponse, notificationsEnabled } from "./flag";

/** Con el módulo apagado la ruta no existe: 404 antes de mirar la sesión. */
export function withNotifications<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>): (...args: Args) => Promise<Response> {
  return async (...args) => (notificationsEnabled() ? handler(...args) : notificationsDisabledResponse());
}

/** Los rechazos previstos responden con su mensaje; lo demás sigue siendo un 500 diagnosticado. */
export async function answer(work: () => Promise<unknown>, status = 200): Promise<Response> {
  try {
    return Response.json((await work()) ?? { ok: true }, { status });
  } catch (error) {
    if (error instanceof NotificationRuleError) return apiError(error.status, "notification_rule", error.message);
    throw error;
  }
}
