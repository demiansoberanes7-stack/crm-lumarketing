import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import {
  deleteMessengerCredentials,
  getMessengerCredentialsByOrg,
  saveMessengerCredentials,
  tokenLast4,
} from "@/server/messenger/credentials";
import {
  channelDisabledResponse,
  isChannelEnabled,
} from "@/server/channels/enabled";
import { verifyZernioToken } from "@/server/zernio";
import { secretForZernioKey } from "@/server/zernio/signature";

export const dynamic = "force-dynamic";

/** 017 — Estado de la conexión de Messenger (el token nunca sale entero). */
export const GET = withOwner(async (session) => {
  if (!isChannelEnabled("messenger")) return channelDisabledResponse();
  const creds = await getMessengerCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      source: creds.source,
      pageId: creds.pageId,
      pageName: creds.pageName,
      accountRef: creds.accountRef,
      status: creds.status,
      tokenLast4: tokenLast4(creds.token),
      hasWebhookSecret: Boolean(creds.webhookSecret),
    },
  });
});

const putSchema = z.object({
  source: z.enum(["zernio", "meta"]).default("meta"),
  pageId: z.string().trim().min(1).nullish(),
  accountRef: z.string().trim().min(1).nullish(),
  /** Vacío = conservar el guardado, si la cuenta es la misma. */
  token: z.string().trim().nullish(),
  /** Vacío = conservar el guardado, si la cuenta es la misma. */
  webhookSecret: z.string().trim().nullish(),
});

/**
 * Guarda la conexión validando ANTES contra la plataforma, igual que el wizard
 * de WhatsApp: un token que no sirve no llega a la base. Solo el propietario
 * de la organización puede hacerlo.
 */
export const PUT = withOwner(async (session, req: Request) => {
  if (!isChannelEnabled("messenger")) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  // `.default()` deja el tipo opcional aunque Zod siempre lo rellene: se fija
  // aquí para que el resto del handler trabaje con un valor cerrado.
  const data = { ...body.data, source: body.data.source ?? "meta" };

  if (data.source === "meta" && !data.pageId) {
    return apiError(
      422,
      "invalid_body",
      "En modo Meta hace falta el ID de la página"
    );
  }
  if (data.source === "zernio" && !data.accountRef) {
    return apiError(
      422,
      "invalid_body",
      "En modo Zernio hace falta el accountId de la cuenta conectada"
    );
  }

  // El secreto se perdía en silencio: la pantalla manda el campo vacío cuando
  // nadie lo tocó, y aquí eso se guardaba como «sin secreto».
  const previous = await getMessengerCredentialsByOrg(session.organizationId);
  const sameAccount =
    previous?.source === data.source &&
    (data.source === "zernio"
      ? previous.accountRef === data.accountRef
      : previous.pageId === data.pageId);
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

  let check: Check;
  try {
    check = await verify({ ...data, token });
  } catch (err) {
    const message = publicMessage(err, "Error de conexion con la plataforma");
    return apiError(503, "platform_unavailable", message);
  }
  if (!check.ok) return apiError(check.status, check.code, check.message);

  try {
    await saveMessengerCredentials({
      organizationId: session.organizationId,
      source: data.source,
      pageId: data.pageId ?? null,
      pageName: check.pageName,
      accountRef: data.accountRef ?? null,
      token,
      webhookSecret,
    });
  } catch (err) {
    const message = publicMessage(err, "Error desconocido al guardar");
    return apiError(500, "save_failed", `No se pudieron guardar las credenciales: ${message}`);
  }

  return Response.json({ ok: true, pageName: check.pageName });
});

/**
 * Desconectar Messenger. Sin la bandera de canal en la puerta a propósito:
 * borrar una credencial que ya no sirve tiene que poder hacerse aunque el canal
 * esté apagado; si no, la fila queda ahí sin forma de limpiarla.
 */
export const DELETE = withOwner(async (session) => {
  await deleteMessengerCredentials(session.organizationId);
  return Response.json({ ok: true });
});

type Check =
  | { ok: true; pageName: string | null }
  | { ok: false; status: number; code: string; message: string };

type VerifyInput = Omit<z.infer<typeof putSchema>, "source" | "token"> & {
  source: "zernio" | "meta";
  token: string;
};

async function verify(data: VerifyInput): Promise<Check> {
  if (data.source === "zernio") {
    try {
      await verifyZernioToken(data.token);
      return { ok: true, pageName: null };
    } catch (err) {
      return translate(err, "La API key de Zernio no es válida");
    }
  }

  // Meta: el token debe ser de ESA página. Un token de otra guardaría
  // credenciales que reciben webhooks de una y contestan por otra.
  try {
    const res = await graphRequest<{ id?: string; name?: string }>(
      `${data.pageId}?fields=id,name`,
      { token: data.token }
    );
    if (res.id && res.id !== data.pageId) {
      return {
        ok: false,
        status: 422,
        code: "id_mismatch",
        message: `El token pertenece a la página ${res.id}, no a ${data.pageId}`,
      };
    }
    return { ok: true, pageName: res.name?.trim() || null };
  } catch (err) {
    return translate(
      err,
      "El token de la página no es válido o no tiene permiso de mensajes (pages_messaging)"
    );
  }
}

function translate(err: unknown, invalidMessage: string): Check {
  if (err instanceof MetaApiError) {
    if (err.status === 0 || err.status === 429 || err.status >= 500) {
      return {
        ok: false,
        status: 503,
        code: "platform_unavailable",
        message: "No se pudo contactar la plataforma; intenta de nuevo",
      };
    }
    return { ok: false, status: 422, code: "invalid_token", message: invalidMessage };
  }
  throw err;
}
