import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { providerFetch } from "@/server/providers/fetch";
import { apiError, parseBody, withOwner } from "@/lib/api";
import {
  deleteTikTokCredentials,
  getTikTokCredentialsByOrg,
  saveTikTokCredentials,
  tokenLast4,
} from "@/server/tiktok/credentials";
import {
  channelDisabledResponse,
  isChannelEnabled,
} from "@/server/channels/enabled";
import { ZERNIO_BASE } from "@/server/zernio";
import { secretForZernioKey } from "@/server/zernio/signature";
import { recordDiagnostic } from "@/server/diagnostics/logger";

export const dynamic = "force-dynamic";

/** Estado de la conexión de TikTok (el token nunca sale entero). */
export const GET = withOwner(async (session) => {
  if (!isChannelEnabled("tiktok")) return channelDisabledResponse();
  const creds = await getTikTokCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      source: creds.source,
      tiktokUserId: creds.tiktokUserId,
      username: creds.username,
      accountRef: creds.accountRef,
      status: creds.status,
      tokenLast4: tokenLast4(creds.token),
      hasWebhookSecret: Boolean(creds.webhookSecret),
    },
  });
});

const putSchema = z.object({
  accountRef: z.string().trim().max(100).min(1),
  tiktokUserId: z.string().trim().max(100).nullish(),
  username: z.string().trim().nullish(),
  /** Vacío = conservar el guardado, si la cuenta es la misma. */
  token: z.string().trim().nullish(),
  /** Vacío = conservar el guardado, si la cuenta es la misma. */
  webhookSecret: z.string().trim().nullish(),
});

/**
 * Guarda la conexión validando ANTES contra Zernio: una API key que no
 * sirve no llega a la base.
 */
export const PUT = withOwner(async (session, req: Request) => {
  if (!isChannelEnabled("tiktok")) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const data = body.data;

  // El secreto se perdía en silencio: la pantalla manda el campo vacío cuando
  // nadie lo tocó, y aquí eso se guardaba como «sin secreto».
  const previous = await getTikTokCredentialsByOrg(session.organizationId);
  const sameAccount =
    previous?.accountRef === data.accountRef;
  const token = data.token || (sameAccount ? previous?.token : null);
  if (!token) {
    return apiError(422, "missing_token", "Falta la API key o el token de la cuenta");
  }
  // Zernio firma con un solo secreto por llave: un canal nuevo hereda el que ya
  // usan los demás, o rechazaría todas sus entregas.
  const webhookSecret =
    data.webhookSecret ||
    (sameAccount ? previous?.webhookSecret : null) ||
    (await secretForZernioKey(token));

  const check = await verify({ ...data, token });
  if (!check.ok) {
    return apiError(check.status, check.code, check.message);
  }

  try {
    await saveTikTokCredentials({
      organizationId: session.organizationId,
      tiktokUserId: data.tiktokUserId ?? null,
      username: check.username ?? data.username ?? null,
      accountRef: data.accountRef,
      token,
      webhookSecret,
    });
  } catch (err) {
    const message = publicMessage(err, "Error desconocido al guardar");
    return apiError(500, "save_failed", `No se pudieron guardar las credenciales de TikTok: ${message}`);
  }

  await recordDiagnostic({
    organizationId: session.organizationId,
    source: "tiktok",
    code: "connection_saved",
    severity: "info",
  });

  return Response.json({ ok: true, username: check.username ?? null });
});

/**
 * Desconectar TikTok. Sin la bandera de canal en la puerta a propósito: una
 * credencial inservible tiene que poder borrarse aunque el canal esté apagado.
 */
export const DELETE = withOwner(async (session) => {
  await deleteTikTokCredentials(session.organizationId);
  await recordDiagnostic({
    organizationId: session.organizationId,
    source: "tiktok",
    code: "disconnected",
    severity: "info",
  });
  return Response.json({ ok: true });
});

type Check =
  | { ok: true; username: string | null }
  | { ok: false; status: number; code: string; message: string };

async function verify(data: Omit<z.infer<typeof putSchema>, "token"> & { token: string }): Promise<Check> {
  const url = `${ZERNIO_BASE}/inbox/conversations?limit=1`;

  let res: Response;
  try {
    res = await providerFetch("zernio", url, {
      headers: { Authorization: `Bearer ${data.token}` },
      signal: AbortSignal.timeout(20_000),
    }, { probe: true });
  } catch {
    return {
      ok: false,
      status: 503,
      code: "platform_unavailable",
      message: "No se pudo contactar la plataforma; intenta de nuevo",
    };
  }

  // Una plataforma saturada o caída no dice nada de la llave: pedir otra sería un consejo falso.
  if (res.status >= 500 || res.status === 429 || res.status === 408) {
    return {
      ok: false,
      status: 503,
      code: res.status === 429 ? "platform_rate_limited" : "platform_unavailable",
      message: res.status === 429
        ? "La plataforma alcanzó su límite de peticiones; espera un minuto e intenta de nuevo"
        : "La plataforma no está respondiendo bien; intenta de nuevo en unos minutos",
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      status: 422,
      code: "invalid_token",
      message: "La API key de Zernio no es válida",
    };
  }

  return { ok: true, username: null };
}
