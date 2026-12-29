import { z } from "zod";
import { providerFetch } from "@/server/providers/fetch";
import { apiError, parseBody, withOwner } from "@/lib/api";
import {
  getInstagramCredentialsByOrg,
  saveInstagramCredentials,
  deleteInstagramCredentials,
  tokenLast4,
} from "@/server/instagram/credentials";
import {
  channelDisabledResponse,
  isChannelEnabled,
} from "@/server/channels/enabled";
import { ZERNIO_BASE } from "@/server/zernio";
import { secretForZernioKey } from "@/server/zernio/signature";
import { recordDiagnostic } from "@/server/diagnostics/logger";

export const dynamic = "force-dynamic";

/** 014 — Estado de la conexión de Instagram (el token nunca sale entero). */
export const GET = withOwner(async (session) => {
  if (!isChannelEnabled("instagram")) return channelDisabledResponse();
  const creds = await getInstagramCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      source: creds.source,
      igUserId: creds.igUserId,
      accountRef: creds.accountRef,
      username: creds.username,
      status: creds.status,
      tokenLast4: tokenLast4(creds.token),
      hasWebhookSecret: Boolean(creds.webhookSecret),
    },
  });
});

const putSchema = z.object({
  source: z.enum(["zernio", "meta"]),
  igUserId: z.string().trim().max(100).nullish(),
  accountRef: z.string().trim().max(100).nullish(),
  username: z.string().trim().nullish(),
  /** Vacío = conservar el guardado, si la cuenta es la misma. */
  token: z.string().trim().nullish(),
  /** Vacío = conservar el guardado, si la cuenta es la misma. */
  webhookSecret: z.string().trim().nullish(),
});

/**
 * Guarda la conexión validando ANTES contra la plataforma, igual que el
 * wizard de WhatsApp: un token que no sirve no llega a la base.
 */
export const PUT = withOwner(async (session, req: Request) => {
  if (!isChannelEnabled("instagram")) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const data = body.data;

  if (data.source === "zernio" && !data.accountRef) {
    return apiError(
      422,
      "invalid_body",
      "En modo Zernio hace falta el accountId de la cuenta conectada"
    );
  }

  if (data.source === "meta" && !data.igUserId) {
    return apiError(
      422,
      "invalid_body",
      "En modo Meta hace falta el IG User ID"
    );
  }

  // El secreto se perdía en silencio: la pantalla manda el campo vacío cuando
  // nadie lo tocó, y aquí eso se guardaba como «sin secreto».
  const previous = await getInstagramCredentialsByOrg(session.organizationId);
  const sameAccount =
    previous?.source === data.source &&
    (data.source === "zernio"
      ? previous.accountRef === data.accountRef
      : previous.igUserId === data.igUserId);
  const token = data.token || (sameAccount ? previous?.token : null);
  if (!token) {
    return apiError(422, "missing_token", "Falta la API key o el token de la cuenta");
  }
  // Zernio firma con un solo secreto por llave: un canal nuevo hereda el que ya
  // usan los demás, o rechazaría todas sus entregas.
  const webhookSecret =
    data.webhookSecret ||
    (sameAccount ? previous?.webhookSecret : null) ||
    (data.source === "zernio" ? await secretForZernioKey(token) : null);

  const check = await verify({ ...data, token });
  if (!check.ok) {
    return apiError(check.status, check.code, check.message);
  }

  try {
    await saveInstagramCredentials({
      organizationId: session.organizationId,
      source: data.source,
      igUserId: data.igUserId ?? data.accountRef ?? "",
      accountRef: data.accountRef ?? null,
      username: check.username ?? data.username ?? null,
      token,
      webhookSecret,
    });
  } catch (err) {
    const code = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") {
      return apiError(409, "account_in_use", "Esa cuenta de Instagram ya está conectada en otro negocio de esta instancia");
    }
    throw err;
  }

  await recordDiagnostic({ organizationId: session.organizationId, source: "instagram", code: "connection_saved", severity: "info" });

  return Response.json({ ok: true, username: check.username ?? null });
});

type Check =
  | { ok: true; username: string | null }
  | { ok: false; status: number; code: string; message: string };

async function verify(data: Omit<z.infer<typeof putSchema>, "token"> & { token: string }): Promise<Check> {
  const url =
    data.source === "meta"
      ? `${process.env.IG_GRAPH_BASE_URL ?? "https://graph.instagram.com"}/${
          process.env.META_GRAPH_API_VERSION ?? "v25.0"
        }/me?fields=id,username`
      : `${ZERNIO_BASE}/inbox/conversations?limit=1`;

  let res: Response;
  try {
    res = await providerFetch(data.source === "meta" ? "instagram" : "zernio", url, {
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
      message:
        data.source === "meta"
          ? "El token de Instagram no es válido o no tiene permiso de mensajes"
          : "La API key de Zernio no es válida",
    };
  }

  if (data.source === "meta") {
    const json = (await res.json().catch(() => null)) as {
      id?: string;
      username?: string;
    } | null;
    if (json?.id && json.id !== data.igUserId) {
      return {
        ok: false,
        status: 422,
        code: "id_mismatch",
        message: `El IG_ID del token es ${json.id}, no ${data.igUserId}`,
      };
    }
    return { ok: true, username: json?.username ?? null };
  }

  return { ok: true, username: null };
}

/** Desconectar Instagram: elimina las credenciales de la organización. */
export const DELETE = withOwner(async (session) => {
  if (!isChannelEnabled("instagram")) return channelDisabledResponse();
  await deleteInstagramCredentials(session.organizationId);
  await recordDiagnostic({ organizationId: session.organizationId, source: "instagram", code: "disconnected", severity: "info" });
  return Response.json({ ok: true });
});
