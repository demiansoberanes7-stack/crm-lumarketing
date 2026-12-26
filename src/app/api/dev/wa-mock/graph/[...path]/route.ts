import { mockGuard } from "@/lib/dev-guard";
import {
  getWaMockState,
  nextN,
  nextOutboundWamid,
} from "@/server/dev/wa-mock-state";

/**
 * Imitación de la Graph API (contrato mocks.md). El cliente real apunta aquí
 * cuando META_GRAPH_BASE_URL = <app>/api/dev/wa-mock/graph — el código de
 * producción no sabe que habla con un mock.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ path: string[] }> };

/** 016 — Catálogo cerrado de Meta para `business_messaging` (mismo que el real). */
const CAPI_EVENT_NAMES = new Set([
  "Purchase",
  "LeadSubmitted",
  "QualifiedLead",
  "InitiateCheckout",
  "AddToCart",
  "ViewContent",
  "OrderCreated",
  "OrderShipped",
  "OrderDelivered",
  "OrderCanceled",
  "OrderReturned",
  "CartAbandoned",
  "RatingProvided",
  "ReviewProvided",
]);

function bearerToken(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7) : "";
}

function invalidTokenResponse(): Response {
  return Response.json(
    {
      error: {
        message: "Invalid OAuth access token - Cannot parse access token",
        type: "OAuthException",
        code: 190,
        fbtrace_id: "mock",
      },
    },
    { status: 401 }
  );
}

/** Un teléfono de Meta es solo dígitos; un BSUID lleva prefijo y punto. */
function esSoloDigitos(valor: string): boolean {
  return /^[0-9]+$/.test(valor);
}

/** Quita el segmento de versión (v25.0/...) si viene en la ruta. */
function normalizePath(path: string[]): string[] {
  return path[0] && /^v\d+/.test(path[0]) ? path.slice(1) : path;
}

/** Campos de Insights que el mock conoce: los del SDK oficial que usa el CRM. */
const INSIGHT_FIELDS = new Set([
  "campaign_id", "campaign_name", "account_currency", "spend", "impressions", "reach",
  "clicks", "unique_clicks", "actions", "action_values", "video_play_actions",
  "video_continuous_2_sec_watched_actions", "unique_video_continuous_2_sec_watched_actions",
  "video_thruplay_watched_actions", "video_avg_time_watched_actions",
  "video_p25_watched_actions", "video_p50_watched_actions", "video_p75_watched_actions",
  "video_p100_watched_actions", "date_start", "date_stop",
]);

/**
 * API de marketing: cuenta, campañas e insights. Imita las tres cosas que
 * tumbaban la lectura real: un campo desconocido rechaza TODA la consulta, la
 * respuesta viene en páginas y un mismo lead llega bajo varios nombres.
 * La cuenta `act_500` conecta bien pero falla al leer campañas.
 */
function metaAdsMock(path: string[], url: URL): Response {
  const graphError = (code: number, message: string) =>
    Response.json({ error: { message, type: "OAuthException", code, fbtrace_id: "mock-ads" } }, { status: 400 });
  if (path.length === 1) {
    return Response.json({ id: path[0], name: "Cuenta de anuncios de prueba", account_status: 1, currency: "USD" });
  }
  if (path[1] === "campaigns") {
    return Response.json({
      data: ["Casas en venta", "Rentas"].map((name, i) => ({ id: `cmp-${i}`, name, objective: "OUTCOME_ENGAGEMENT", status: i ? "PAUSED" : "ACTIVE" })),
    });
  }
  if (path[1] !== "insights") return graphError(100, "(#100) Unknown path");
  if (path[0] === "act_500") return graphError(10, "(#10) Permission denied");
  const unknown = (url.searchParams.get("fields") ?? "").split(",").find((field) => !INSIGHT_FIELDS.has(field));
  if (unknown) return graphError(100, `(#100) ${unknown} is not valid for fields param.`);

  // 2 campañas × 10 días, de 15 en 15 aunque se pidan más.
  const rows = Array.from({ length: 20 }, (_, i) => {
    const day = new Date(Date.now() - (1 + (i % 10)) * 86_400_000).toISOString().slice(0, 10);
    return {
      campaign_id: `cmp-${Math.floor(i / 10)}`,
      campaign_name: i < 10 ? "Casas en venta" : "Rentas",
      account_currency: "USD",
      spend: "10.00", impressions: "1000", reach: "800", clicks: "50", unique_clicks: "40",
      actions: [
        { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "4" },
        { action_type: "lead", value: "1" },
        { action_type: "onsite_conversion.lead_grouped", value: "1" },
        { action_type: "video_view", value: "100" },
      ],
      video_thruplay_watched_actions: [{ action_type: "video_view", value: "30" }],
      date_start: day,
      date_stop: day,
    };
  });
  const start = Number(url.searchParams.get("after") ?? 0);
  const end = start + 15;
  return Response.json({
    data: rows.slice(start, end),
    paging: { cursors: { after: String(end) }, ...(end < rows.length ? { next: `${url.origin}/siguiente` } : {}) },
  });
}

export async function GET(req: Request, ctx: Params) {
  const guard = mockGuard();
  if (guard) return guard;
  const path = normalizePath((await ctx.params).path);
  const token = bearerToken(req);
  if (token.endsWith("-invalid")) return invalidTokenResponse();

  if (path[0]?.startsWith("act_")) return metaAdsMock(path, new URL(req.url));

  // GET {mediaId} (ids "media...") → metadata de adjunto (media proxy del bot)
  if (path.length === 1 && path[0]!.startsWith("media")) {
    const origin = new URL(req.url).origin;
    return Response.json({
      id: path[0],
       mime_type: path[0]!.includes("pdf")
         ? "application/pdf"
         : path[0]!.includes("audio") || path[0]!.includes("voice")
           ? "audio/ogg; codecs=opus"
           : "image/jpeg",
      file_size: 13,
      url: `${origin}/api/dev/wa-mock/media-file/${path[0]}`,
    });
  }

  // 017 — GET {psid}?fields=first_name,last_name → perfil de quien escribe
  // por Messenger (la ingesta lo consulta la primera vez que ve un PSID).
  const fields = new URL(req.url).searchParams.get("fields") ?? "";
  if (path.length === 1 && fields.includes("first_name")) {
    return Response.json({
      id: path[0],
      first_name: "Cliente",
      last_name: "de Messenger",
    });
  }

  // 017 — GET {pageId}?fields=id,name → validación de la página de Facebook
  if (path.length === 1 && /(^|,)name(,|$)/.test(fields)) {
    return Response.json({ id: path[0], name: "Página de prueba Zorro Tech" });
  }

  // GET {phoneNumberId}?fields=... → validación del wizard
  if (path.length === 1) {
    return Response.json({
      display_phone_number: "+52 55 0000 0000",
      verified_name: "Número de prueba Zorro Tech",
      id: path[0],
    });
  }

  return Response.json({});
}

export async function POST(req: Request, ctx: Params) {
  const guard = mockGuard();
  if (guard) return guard;
  const path = normalizePath((await ctx.params).path);
  const token = bearerToken(req);
  if (token.endsWith("-invalid")) return invalidTokenResponse();

  // POST {phoneNumberId}/media (multipart, 008) → id de media subido.
  // Va ANTES del parseo JSON: el body es form-data.
  if (path.length === 2 && path[1] === "media") {
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof Blob)) {
      return Response.json(
        { error: { message: "missing file", type: "GraphMethodException", code: 100 } },
        { status: 400 }
      );
    }
    // El id arranca con "media" para que el GET de metadata lo resuelva.
    return Response.json({ id: `media-up-${nextN()}` });
  }

  // Messenger Send API file upload: page/message_attachments (multipart).
  if (path.length === 2 && path[1] === "message_attachments") {
    const form = await req.formData().catch(() => null);
    if (!form?.get("filedata")) {
      return Response.json({ error: { message: "missing filedata", code: 100 } }, { status: 400 });
    }
    return Response.json({ attachment_id: `mock-attachment-${nextN()}` });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  // 016 — POST {datasetId}/events: Conversions API. Imita las tres cosas que
  // de verdad importan del endpoint real: el catálogo cerrado de nombres, la
  // exigencia del ctwa_clid, y —sobre todo— que Meta puede responder 200
  // DESCARTANDO el evento. Los datasets terminados en "-fail" reproducen eso
  // último, que es el modo de fallo que nadie ve venir.
  if (path.length === 2 && path[1] === "events") {
    const state = getWaMockState();
    const events = Array.isArray(body.data)
      ? (body.data as Record<string, unknown>[])
      : [];
    const event = events[0];
    const eventName = String(event?.event_name ?? "");
    const userData = (event?.user_data ?? {}) as Record<string, unknown>;
    const ctwaClid = userData.ctwa_clid ? String(userData.ctwa_clid) : null;

    if (!CAPI_EVENT_NAMES.has(eventName)) {
      return Response.json(
        {
          error: {
            message: `(#100) Invalid parameter: event_name ${eventName || "(vacío)"}`,
            type: "GraphMethodException",
            code: 100,
            fbtrace_id: "mock-capi-badname",
          },
        },
        { status: 400 }
      );
    }
    if (!ctwaClid) {
      return Response.json(
        {
          error: {
            message: "Messaging Event Invalid Ctwa Clid",
            type: "GraphMethodException",
            code: 100,
            error_subcode: 2804087,
            fbtrace_id: "mock-capi-noclid",
          },
        },
        { status: 400 }
      );
    }

    const datasetId = path[0]!;
    state.capiEvents.push({
      n: nextN(),
      datasetId,
      eventName,
      ctwaClid,
      customData:
        (event?.custom_data as Record<string, unknown> | undefined) ?? null,
      body,
      at: new Date().toISOString(),
    });

    // El 200 mentiroso: recibido por HTTP, descartado por Meta.
    const received = datasetId.endsWith("-fail") ? 0 : 1;
    return Response.json({
      events_received: received,
      messages: [],
      fbtrace_id: `mock-capi-${state.capiEvents.length}`,
    });
  }

  // POST {phoneNumberId}/messages con status:"read" → typing/leído:
  // NO es un mensaje saliente — no contamina el outbox.
  if (path.length === 2 && path[1] === "messages" && body.status === "read") {
    return Response.json({ success: true });
  }

  // POST {phoneNumberId}/messages → registra en el outbox
  if (path.length === 2 && path[1] === "messages") {
    const state = getWaMockState();

    const messengerRecipient = body.recipient as { id?: string } | undefined;
    if (messengerRecipient?.id) {
      const waMessageId = nextOutboundWamid();
      state.outbox.push({
        n: nextN(),
        waMessageId,
        phoneNumberId: path[0]!,
        to: "",
        recipient: messengerRecipient.id,
        type: String((body.message as { attachment?: { type?: string }; text?: string } | undefined)?.attachment?.type ?? "text"),
        body,
        at: new Date().toISOString(),
      });
      return Response.json({ recipient_id: messengerRecipient.id, message_id: waMessageId });
    }

    /**
     * Meta espera un TELEFONO en `to`. Un BSUID ahi devuelve 131026 — «el
     * destinatario no puede recibir mensajes» — y el mock lo replica.
     *
     * Sin esto, mandar el BSUID en el campo equivocado pasaba en verde aqui y
     * fallaba en produccion, que es exactamente lo que ocurrio. El BSUID va
     * en `recipient`, con `recipient_type: "individual"`.
     */
    const destino = body.to as string | undefined;
    if (destino && !esSoloDigitos(destino)) {
      return Response.json(
        {
          error: {
            message:
              "(#131026) Message undeliverable: recipient is not a valid WhatsApp user",
            code: 131026,
            type: "OAuthException",
          },
        },
        { status: 400 }
      );
    }
    const n = nextN();
    const waMessageId = nextOutboundWamid();
    state.outbox.push({
      n,
      waMessageId,
      phoneNumberId: path[0]!,
      to: String(body.to ?? ""),
      // Se guarda aparte para que un self-test pueda comprobar EN QUE CAMPO
      // viajo el destinatario, que es de lo que dependia el fallo.
      ...(body.recipient ? { recipient: String(body.recipient) } : {}),
      type: String(body.type ?? "text"),
      body,
      at: new Date().toISOString(),
    });
    return Response.json({
      messaging_product: "whatsapp",
      contacts: [{ input: body.to, wa_id: body.to }],
      messages: [{ id: waMessageId }],
    });
  }

  // POST {wabaId}/subscribed_apps → suscripción (con o sin override)
  if (path.length === 2 && path[1] === "subscribed_apps") {
    return Response.json({ success: true });
  }

  return Response.json({});
}

export async function DELETE(req: Request, ctx: Params) {
  const guard = mockGuard();
  if (guard) return guard;
  const token = bearerToken(req);
  if (token.endsWith("-invalid")) return invalidTokenResponse();
  await ctx.params;
  return Response.json({ success: true });
}
