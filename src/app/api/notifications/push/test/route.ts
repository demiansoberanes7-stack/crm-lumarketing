import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { withPush } from "@/server/notifications/push-http";
import { sendTestPush } from "@/server/notifications/push";

export const POST = withPush(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, z.object({ id: z.string().min(1).max(255) }));
  if (!body.ok) return body.response;
  const limit = await checkDistributedRateLimit(`push-test:${session.userId}`, { max: 10, windowMs: 10 * 60_000 });
  if (!limit.allowed) return apiError(429, "rate_limited", "Demasiadas pruebas; espera unos minutos.");
  const result = await sendTestPush(session, body.data.id);
  if (result === "not_found") return apiError(404, "not_found", "Ese dispositivo ya no está.");
  return result === "ok" ? Response.json({ ok: true }) : apiError(502, "push_failed", result);
}));
