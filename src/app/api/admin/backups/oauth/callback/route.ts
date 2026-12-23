import { publicMessage } from "@/lib/public-error";
import { cookies } from "next/headers";
import { withOwner } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { exchangeBackupAuthCode } from "@/server/backups/google-auth";
import { BACKUP_OAUTH_COOKIE, clearBackupOAuthCookie, readBackupOAuthState } from "@/server/backups/oauth-state";
import { connectGoogleDrive } from "@/server/backups/service";

export const dynamic = "force-dynamic";

/** Vuelta de Google. Siempre redirige: el resultado se lee en la pantalla de respaldos. */
export const GET = withOwner(async (session, req: Request) => {
  const finish = (result: string) => {
    const base = getEnv().APP_BASE_URL.replace(/\/+$/, "");
    return new Response(null, {
      status: 302,
      headers: {
        location: `${base}/settings/performance?respaldo=${encodeURIComponent(result)}#admin-backups-title`,
        "set-cookie": clearBackupOAuthCookie,
      },
    });
  };

  const params = new URL(req.url).searchParams;
  if (params.get("error")) return finish("Cancelaste la conexión en Google. No se cambió nada.");
  const pending = readBackupOAuthState(
    (await cookies()).get(BACKUP_OAUTH_COOKIE)?.value,
    session.userId,
    params.get("state") ?? ""
  );
  const code = params.get("code");
  if (!pending || !code) return finish("La conexión venció. Vuelve a empezar.");

  try {
    await connectGoogleDrive(session.userId, await exchangeBackupAuthCode(pending, code));
    return finish("ok");
  } catch (cause) {
    return finish(publicMessage(cause, "No se pudo conectar Google Drive."));
  }
});
