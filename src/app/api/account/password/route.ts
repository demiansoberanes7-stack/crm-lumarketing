import { headers } from "next/headers";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { revokeExternalAccess } from "@/server/auth/revoke-access";
import { AUTH_RATE_LIMIT, checkDistributedRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const schemaBody = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

/** Cada persona cambia su propia contraseña; sus demás accesos se cierran. */
export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, schemaBody);
  if (!body.ok) return body.response;

  // Pide la contraseña actual, así que también se puede adivinar a fuerza de intentos.
  const limit = await checkDistributedRateLimit(`account-password:${session.userId}`, AUTH_RATE_LIMIT);
  if (!limit.allowed) return apiError(429, "rate_limited", "Demasiados intentos; espera unos minutos");

  try {
    const result = await getAuth().api.changePassword({
      body: { ...body.data, revokeOtherSessions: true },
      headers: await headers(),
      returnHeaders: true,
    });
    await revokeExternalAccess(session.userId);
    const response = Response.json({ ok: true });
    // Al cerrar las demás sesiones se emite una nueva para esta pantalla.
    for (const cookie of result.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
    return response;
  } catch (err) {
    if ((err as { body?: { code?: string } }).body?.code === "INVALID_PASSWORD") {
      return apiError(422, "invalid_password", "La contraseña actual no es correcta");
    }
    throw err;
  }
});
