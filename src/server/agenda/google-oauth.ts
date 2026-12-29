/**
 * Google Calendar — conexión con OAuth por redirect (callback).
 *
 * Antes el dueño tenía que conseguir el refresh token a mano (consent screen,
 * copiar, pegar). Aquí el CRM abre el consentimiento de Google y lo canjea por
 * él: el `state` de un solo uso (tabla `google_oauth_state`, 10 minutos) ata la
 * vuelta de Google a la organización que inició el flujo y lleva el client
 * secret cifrado que hace falta para el intercambio del `code`.
 *
 * Sin SDK: la constitución no admite dependencias nuevas para esto.
 */
import { providerFetch } from "@/server/providers/fetch";
import { randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { decryptSecret, encryptSecret, unsealSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import { GOOGLE_CONSENT_SCOPE } from "@/server/agenda/connectors/google";

/** Validez del `state`: tiempo suficiente para autorizar a mano, nada más. */
const STATE_TTL_MS = 10 * 60 * 1000;

export type GoogleOAuthPending = {
  clientId: string;
  clientSecret: string;
  calendarId: string;
  /**
   * A quién pertenece lo que se va a guardar: `null` = el calendario del
   * negocio. Viene DE LA FILA DE ESTADO, no del body del callback: el único
   * modo de que una persona no pueda desconectar ni sobrescribir el calendario
   * del negocio es que eso lo decida lo que se guardó al iniciar el flujo.
   */
  userId: string | null;
  /** Servicio que se conecta; null = calendario. */
  service: string | null;
  verifier: string | null;
};

function baseUrl(path: string): string {
  const base = getEnv().APP_BASE_URL.replace(/\/+$/, "");
  return `${base}${path}`;
}

/** URI de vuelta que debe coincidir EXACTAMENTE con la registrada en Google Cloud. */
export function googleOAuthRedirectUri(): string {
  return baseUrl("/api/settings/google/oauth/callback");
}

/**
 * URL del consentimiento de Google (offline access → devuelve refresh token).
 *
 * La pantalla vive en `accounts.google.com`; `oauth2.googleapis.com` solo
 * atiende el canje de tokens y responde 404 a esta ruta.
 */
export function googleConsentUrl(input: { clientId: string; state: string }): string {
  const url = new URL(`${getEnv().GOOGLE_ACCOUNTS_BASE_URL}/o/oauth2/v2/auth`);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", googleOAuthRedirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_CONSENT_SCOPE);
  // `offline` + `consent` es la única forma de que Google entregue refresh token
  // siempre; sin `prompt=consent` no lo repite en sesiones siguientes.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", input.state);
  return url.toString();
}

/**
 * Abre un flujo: guarda el estado pendiente (client secret cifrado) y devuelve
 * la URL a la que mandar al navegador. Los estados vencidos de la organización
 * se podan en la misma pasada.
 */
export async function startGoogleOAuth(input: {
  organizationId: string;
  clientId: string;
  clientSecret: string;
  calendarId?: string | null;
  /** `null`/ausente = flujo del negocio; un id = el calendario personal de esa persona. */
  userId?: string | null;
}): Promise<string> {
  const db = getDb();
  await db
    .delete(schema.googleOauthState)
    .where(
      and(
        scoped(schema.googleOauthState.organizationId, input.organizationId),
        lt(schema.googleOauthState.expiresAt, new Date())
      )
    );

  const state = randomUUID();
  const secret = encryptSecret(input.clientSecret);
  await db.insert(schema.googleOauthState).values({
    id: newId("googleOauthState"),
    organizationId: input.organizationId,
    userId: input.userId ?? null,
    state,
    clientId: input.clientId,
    clientSecretCipher: secret.cipher,
    clientSecretIv: secret.iv,
    clientSecretTag: secret.tag,
    calendarId: input.calendarId?.trim() || "primary",
    expiresAt: new Date(Date.now() + STATE_TTL_MS),
  });

  return googleConsentUrl({ clientId: input.clientId, state });
}

/**
 * Canjea el `state` por las credenciales pendientes y lo consume (un solo
 * uso): estado ajeno, vencido o repetido ⇒ null. La organización se compara en
 * la query, no después: el `state` es un identificador opaco, no un secreto
 * que autorice por sí solo.
 *
 * Devuelve el `userId` del estado para que la ruta decida si quien vuelve
 * puede escribir ESE calendario: el dueño del negocio no puede acabar con la
 * conexión personal de un miembro, ni un miembro con la del negocio.
 */
export async function consumeGoogleOAuthState(
  organizationId: string,
  state: string
): Promise<GoogleOAuthPending | null> {
  if (!state) return null;
  const db = getDb();
  // Un solo uso, pase lo que pase: borrar y leer es una sola operación, así dos
  // vueltas a la vez con el mismo estado no pasan las dos.
  const [row] = await db
    .delete(schema.googleOauthState)
    .where(
      and(
        scoped(schema.googleOauthState.organizationId, organizationId),
        eq(schema.googleOauthState.state, state)
      )
    )
    .returning();
  if (!row) return null;

  if (row.expiresAt.getTime() < Date.now()) return null;

  return {
    clientId: row.clientId,
    clientSecret: decryptSecret({
      cipher: row.clientSecretCipher,
      iv: row.clientSecretIv,
      tag: row.clientSecretTag,
    }),
    calendarId: row.calendarId,
    userId: row.userId ?? null,
    service: row.service ?? null,
    verifier: unsealSecret(row.verifier ?? null),
  };
}

/** Error tipado del intercambio: la ruta lo traduce a un redirect legible. */
export class GoogleOAuthExchangeError extends Error {}

/** Canjea el `code` de Google por el refresh token. */
export async function exchangeGoogleAuthCode(input: {
  clientId: string;
  clientSecret: string;
  code: string;
}): Promise<{ refreshToken: string }> {
  let res: Response;
  try {
    res = await providerFetch("google_oauth", `${getEnv().GOOGLE_OAUTH_BASE_URL}/token`, {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: input.code,
        client_id: input.clientId,
        client_secret: input.clientSecret,
        redirect_uri: googleOAuthRedirectUri(),
        grant_type: "authorization_code",
      }).toString(),
    });
  } catch (err) {
    throw new GoogleOAuthExchangeError(`No se pudo contactar a Google: ${String(err)}`);
  }

  const data = (await res.json().catch(() => null)) as {
    refresh_token?: string;
    access_token?: string;
    error_description?: string;
    error?: string;
  } | null;

  if (!res.ok || !data?.access_token) {
    throw new GoogleOAuthExchangeError(
      data?.error_description ?? data?.error ?? `Google rechazó el código (${res.status})`
    );
  }
  if (!data.refresh_token) {
    // Google solo lo entrega la primera vez o con prompt=consent; sin él no
    // hay forma de renovar el access token una hora después.
    throw new GoogleOAuthExchangeError(
      "Google no devolvió refresh token. Publica la app y repite la conexión."
    );
  }
  return { refreshToken: data.refresh_token };
}

/**
 * A dónde volver después del callback, con el resultado a la vista.
 *
 * El `scope` es lo que permite que la pantalla explique QUÉ calendario se
 * conectó: el del negocio y el personal de quien autoriza vuelven al mismo
 * `/settings/google`, y un «Google conectado» a secas dejaría al dueño sin
 * saber si acaba de mover la conexión de su empresa o la suya propia.
 */
export function googleOAuthReturnUrl(
  result: "ok" | string,
  userId?: string | null
): string {
  // `encodeURIComponent`, no `URLSearchParams`: los motivos largos llevan
  // espacios y `searchParams` los convierte en `+`, que un `decodeURIComponent`
  // —el de las pruebas y el de cualquier que copie el enlace— deja como signo.
  const query =
    result === "ok" ? "connected=1" : `error=${encodeURIComponent(result)}`;
  return baseUrl(`/settings/google?${query}${userId ? "&scope=personal" : ""}`);
}
