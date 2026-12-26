import { notificationsDisabledResponse } from "./flag";
import { withNotifications } from "./http";
import { pushEnabled } from "./push";

/** Mientras la función esté apagada, sus rutas no existen. */
export function withPush<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>): (...args: Args) => Promise<Response> {
  const inner = withNotifications(handler);
  return async (...args) => (pushEnabled() ? inner(...args) : notificationsDisabledResponse());
}
