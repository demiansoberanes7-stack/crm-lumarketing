import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isHumanAgentWindowOpen, isWindowOpenFor, windowRemainingMsFor } from "@/server/inbox/window";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { disabledChannelsFor } from "@/server/ai/channel-policy";
import { commentGroupKey, foldCommentThreads, parseCommentIdentity } from "@/lib/comment-thread";
import type { Channel } from "@/lib/channels";
import { isPersonalSend } from "@/lib/scheduled-send";
import type { ConversationCountsDto, ConversationDto } from "@/lib/types";
import { digitsOnly, normalizeText } from "@/lib/search";
import { unaccented } from "@/server/name-search";
import { recordEvent } from "@/server/notifications/events";
import { ensureReadSchema } from "@/server/read-schema";

// Toda subconsulta de `message` filtra también por negocio: el índice es
// (organization_id, conversation_id, created_at) y sin la primera columna
// Postgres recorre todos los mensajes por cada conversación de la lista.
function effectiveLastInboundAtSql() {
  const latestInbound = sql<Date | null>`(
    select coalesce(m.wa_timestamp, m.created_at)
    from message m
    where m.conversation_id = ${schema.conversation.id}
      and m.organization_id = ${schema.conversation.organizationId}
      and m.direction = 'in'
    order by coalesce(m.wa_timestamp, m.created_at) desc
    limit 1
  )`;
  return sql<Date | null>`coalesce(${schema.conversation.lastInboundAt}, ${latestInbound})`
    .mapWith(schema.conversation.lastInboundAt);
}

const previewSql = () => sql<string | null>`(
  select coalesce(m.text, m.type)
  from message m
  where m.conversation_id = ${schema.conversation.id}
    and m.organization_id = ${schema.conversation.organizationId}
  order by m.created_at desc
  limit 1
)`;
const lastDirectionSql = () => sql<"in" | "out" | null>`(
  select m.direction
  from message m
  where m.conversation_id = ${schema.conversation.id}
    and m.organization_id = ${schema.conversation.organizationId}
  order by m.created_at desc, m.id desc
  limit 1
)`;
const stageSql = () => sql<string | null>`(
  select s.name from lead l
  join pipeline_stage s on s.id = l.stage_id
  where l.contact_id = ${schema.contact.id}
  limit 1
)`;

export async function listConversations(
  organizationId: string,
  since?: Date,
  /** 053: filtra por canal (el selector de envío de cotizaciones). */
  channel?: Channel,
  access?: { userId: string; admin: boolean }
): Promise<ConversationDto[]> {
  await ensureReadSchema();
  const db = getDb();
  const rowsQuery = db
    .select({
      conversation: schema.conversation,
      contact: schema.contact,
      preview: previewSql(),
      lastMessageDirection: lastDirectionSql(),
      stageName: stageSql(),
      effectiveLastInboundAt: effectiveLastInboundAtSql(),
    })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.isTest, false),
        channel ? eq(schema.conversation.channel, channel) : undefined,
        since ? gt(schema.conversation.updatedAt, since) : undefined,
        access && !access.admin
          ? eq(schema.contact.assignedUserId, access.userId)
          : undefined
      )
    )
    .orderBy(desc(sql`coalesce(${schema.conversation.lastMessageAt}, ${schema.conversation.createdAt})`));

  const [rows, disabledChannels] = await Promise.all([
    rowsQuery,
    disabledChannelsFor(organizationId),
  ]);
  // Una fila por PERSONA en Comentarios: las conversaciones viejas por post
  // (y la nueva por autor) se funden aquí, sin mover ni borrar filas.
  return foldCommentThreads(rows).map((r) => {
    // Recupera conversaciones antiguas donde el mensaje sí quedó persistido
    // pero el marcador de ventana no (p. ej. una ingesta parcial previa).
    const conversation = r.conversation.lastInboundAt || !r.effectiveLastInboundAt
      ? r.conversation
      : { ...r.conversation, lastInboundAt: r.effectiveLastInboundAt };
    return serializeConversation(
      conversation,
      r.contact,
      r.preview,
      r.stageName,
      !disabledChannels.includes(conversation.channel as Channel),
      r.lastMessageDirection
    );
  });
}

/** Filtros de la Bandeja. Son los mismos que el navegador aplica a lo ya cargado. */
export type ConversationFilters = {
  /** Canales visibles en el panel; lo oculto no se lista ni se cuenta. */
  channels: Channel[];
  channel?: Channel;
  q?: string;
  stage?: string;
  advisor?: string;
  filter?: "unread" | "waiting";
  /** Con actividad desde esta fecha. Solo la usa el servidor MCP. */
  updatedAfter?: Date;
};

export type ConversationPage = {
  conversations: ConversationDto[];
  nextCursor: string | null;
};

type InboxAccess = { userId: string; admin: boolean };

// En milisegundos: es la precisión que viaja en el cursor. `collate "C"` hace
// que Postgres desempate los ids igual que JavaScript compara textos.
const sortAtSql = () =>
  sql<Date>`date_trunc('milliseconds', coalesce(${schema.conversation.lastMessageAt}, ${schema.conversation.createdAt}))`
    .mapWith(schema.conversation.createdAt);
const sortIdSql = () => sql`${schema.conversation.id} collate "C"`;

/**
 * Hilos de Comentarios agrupados por persona (igual que `foldCommentThreads`,
 * pero en SQL: por páginas, dos hilos de la misma persona pueden caer en
 * páginas distintas). `top` marca la fila que representa a la persona.
 */
function commentGroups(organizationId: string, access?: InboxAccess) {
  const key = sql`regexp_replace(ct.wa_identity, '^(igc|fbc|ttc):(.*:)?([^:]*)$', '\\1:\\3')`;
  const newest = sql`date_trunc('milliseconds', coalesce(c.last_message_at, c.created_at)) desc, c.id collate "C" desc`;
  return sql`(
    select c.id,
      first_value(c.id) over (partition by ${key} order by ${newest}) as top,
      sum(c.unread_count) over (partition by ${key}) as unread
    from conversation c
    join contact ct on ct.id = c.contact_id
    where c.organization_id = ${organizationId}
      and c.channel = 'comments' and c.is_test = false
      ${access && !access.admin ? sql`and ct.assigned_user_id = ${access.userId}` : sql``}
  )`;
}
const isTopSql = sql`(comment_group.id is null or comment_group.top = comment_group.id)`;
const unreadSql = () =>
  sql<number>`coalesce(comment_group.unread, ${schema.conversation.unreadCount})`.mapWith(Number);

const likeLiteral = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

/** Misma regla que `matchesQuery`: nombre sin acentos, o teléfono por dígitos. */
function inboxSearch(q: string | undefined): SQL | undefined {
  const text = normalizeText((q ?? "").trim());
  if (!text) return undefined;
  const digits = digitsOnly(text);
  return or(
    sql`${unaccented(schema.contact.name)} like ${likeLiteral(text)}`,
    digits.length >= 3
      ? sql`regexp_replace(coalesce(${schema.contact.phone}, ''), '\\D', '', 'g') like ${`%${digits}%`}`
      : undefined
  );
}

const personFilters = (filters: ConversationFilters): SQL | undefined =>
  and(
    inboxSearch(filters.q),
    filters.stage ? sql`${stageSql()} = ${filters.stage}` : undefined,
    filters.advisor ? eq(schema.contact.assignedUserId, filters.advisor) : undefined
  );

const visibleInbox = (organizationId: string, channels: Channel[], access?: InboxAccess): SQL | undefined =>
  and(
    scoped(
      schema.conversation.organizationId,
      organizationId,
      eq(schema.conversation.isTest, false),
      inArray(schema.conversation.channel, channels),
      access && !access.admin ? eq(schema.contact.assignedUserId, access.userId) : undefined
    ),
    isTopSql
  );

export const conversationSortKey = (sortAt: Date, id: string) => `${sortAt.toISOString()}|${id}`;

export function parseConversationCursor(value: string): { at: Date; id: string } | null {
  const cut = value.indexOf("|");
  const at = new Date(value.slice(0, Math.max(cut, 0)));
  const id = value.slice(cut + 1);
  return cut > 0 && id && !Number.isNaN(at.getTime()) ? { at, id } : null;
}

/**
 * Una página de la Bandeja, o solo los chats que cambiaron (`ids`). Traer la
 * lista completa en cada mensaje movía más de 1 MB de la base por aviso.
 * Con `ids` no se aplican filtros: el navegador necesita el chat al día aunque
 * haya dejado de cumplirlos (por ejemplo, uno que se acaba de leer).
 */
export async function listConversationPage(
  organizationId: string,
  filters: ConversationFilters,
  page: { limit: number; cursor?: { at: Date; id: string }; ids?: string[]; contactId?: string },
  access?: InboxAccess
): Promise<ConversationPage> {
  if (filters.channels.length === 0) return { conversations: [], nextCursor: null };
  await ensureReadSchema();
  const direct = page.ids !== undefined || page.contactId !== undefined;
  const groups = commentGroups(organizationId, access);
  const rowsQuery = getDb()
    .select({
      conversation: schema.conversation,
      contact: {
        id: schema.contact.id,
        name: schema.contact.name,
        phone: schema.contact.phone,
        assignedUserId: schema.contact.assignedUserId,
      },
      // El renglón muestra una línea; un comentario viejo necesita el texto
      // completo para recortarle la cabecera de la publicación.
      preview: sql<string | null>`case when ${schema.conversation.channel} = 'comments'
        then ${previewSql()} else left(${previewSql()}, 200) end`,
      lastMessageDirection: lastDirectionSql(),
      stageName: stageSql(),
      effectiveLastInboundAt: effectiveLastInboundAtSql(),
      unreadCount: unreadSql(),
      sortAt: sortAtSql(),
    })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.conversation.contactId, schema.contact.id))
    .leftJoin(sql`${groups} comment_group`, sql`comment_group.id = ${schema.conversation.id}`)
    .where(
      and(
        visibleInbox(organizationId, filters.channels, access),
        page.ids
          ? or(
              inArray(schema.conversation.id, page.ids),
              sql`exists (select 1 from ${groups} changed
                where changed.top = ${schema.conversation.id}
                  and ${inArray(sql`changed.id`, page.ids)})`
            )
          : undefined,
        page.contactId ? eq(schema.contact.id, page.contactId) : undefined,
        direct ? undefined : personFilters(filters),
        !direct && filters.channel ? eq(schema.conversation.channel, filters.channel) : undefined,
        !direct && filters.updatedAfter ? sql`${sortAtSql()} >= ${filters.updatedAfter.toISOString()}::timestamp` : undefined,
        !direct && filters.filter === "unread" ? sql`${unreadSql()} > 0` : undefined,
        !direct && filters.filter === "waiting" ? sql`${lastDirectionSql()} = 'in'` : undefined,
        page.cursor
          ? sql`(${sortAtSql()}, ${sortIdSql()}) < (${page.cursor.at.toISOString()}::timestamp, ${page.cursor.id})`
          : undefined
      )
    )
    .orderBy(desc(sortAtSql()), desc(sortIdSql()))
    .limit(page.limit + 1);

  const [rows, disabledChannels] = await Promise.all([rowsQuery, disabledChannelsFor(organizationId)]);
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  return {
    conversations: shown.map((r) => ({
      ...serializeConversation(
        {
          ...r.conversation,
          unreadCount: r.unreadCount,
          lastInboundAt: r.conversation.lastInboundAt ?? r.effectiveLastInboundAt,
        },
        r.contact,
        r.preview,
        r.stageName,
        !disabledChannels.includes(r.conversation.channel as Channel),
        r.lastMessageDirection
      ),
      sortKey: conversationSortKey(r.sortAt, r.conversation.id),
    })),
    nextCursor: rows.length > page.limit && last ? conversationSortKey(last.sortAt, last.conversation.id) : null,
  };
}

/** Conteos de los botones de la Bandeja: con páginas, el navegador ya no los puede sacar. */
export async function countConversations(
  organizationId: string,
  filters: ConversationFilters,
  access?: InboxAccess
): Promise<ConversationCountsDto> {
  if (filters.channels.length === 0) return { total: 0, channels: {}, stages: [] };
  await ensureReadSchema();
  const db = getDb();
  const matches = personFilters(filters) ?? sql`true`;
  const [byChannel, stages] = await Promise.all([
    db
      .select({
        channel: schema.conversation.channel,
        total: sql<number>`count(*)`.mapWith(Number),
        all: sql<number>`count(*) filter (where ${matches})`.mapWith(Number),
        unread: sql<number>`count(*) filter (where ${matches} and ${unreadSql()} > 0)`.mapWith(Number),
        waiting: sql<number>`count(*) filter (where ${matches} and ${lastDirectionSql()} = 'in')`.mapWith(Number),
      })
      .from(schema.conversation)
      .innerJoin(schema.contact, eq(schema.conversation.contactId, schema.contact.id))
      .leftJoin(sql`${commentGroups(organizationId, access)} comment_group`, sql`comment_group.id = ${schema.conversation.id}`)
      .where(visibleInbox(organizationId, filters.channels, access))
      .groupBy(schema.conversation.channel),
    db
      .select({ name: schema.pipelineStage.name })
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          organizationId,
          sql`exists (
            select 1 from lead l
            join conversation c on c.contact_id = l.contact_id
            join contact ct on ct.id = c.contact_id
            where l.stage_id = pipeline_stage.id
              and c.organization_id = ${organizationId} and c.is_test = false
              ${access && !access.admin ? sql`and ct.assigned_user_id = ${access.userId}` : sql``}
          )`
        )
      )
      .orderBy(schema.pipelineStage.position),
  ]);
  return {
    total: byChannel.reduce((sum, row) => sum + row.total, 0),
    channels: Object.fromEntries(
      byChannel.map((row) => [row.channel, { all: row.all, unread: row.unread, waiting: row.waiting }])
    ),
    stages: [...new Set(stages.map((row) => row.name))],
  };
}

export async function getConversation(
  organizationId: string,
  conversationId: string,
  access?: { userId: string; admin: boolean }
) {
  await ensureReadSchema();
  const db = getDb();
  const rows = await db
    .select({ conversation: schema.conversation, contact: schema.contact })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .where(
      scoped(
          schema.conversation.organizationId,
          organizationId,
          eq(schema.conversation.id, conversationId),
          access && !access.admin
            ? eq(schema.contact.assignedUserId, access.userId)
            : undefined
      )
    )
    .limit(1);
  const row = rows[0];
  if (!row || row.conversation.lastInboundAt) return row ?? null;

  const [latestInbound] = await db
    .select({ waTimestamp: schema.message.waTimestamp, createdAt: schema.message.createdAt })
    .from(schema.message)
    .where(
      and(
        eq(schema.message.organizationId, organizationId),
        eq(schema.message.conversationId, conversationId),
        eq(schema.message.direction, "in")
      )
    )
    .orderBy(desc(sql`coalesce(${schema.message.waTimestamp}, ${schema.message.createdAt})`))
    .limit(1);
  const lastInboundAt = latestInbound?.waTimestamp ?? latestInbound?.createdAt ?? null;
  return lastInboundAt
    ? { ...row, conversation: { ...row.conversation, lastInboundAt } }
    : row;
}

/**
 * Conversaciones que forman el hilo de una PERSONA en Comentarios: la
 * representativa (la que se abrió) más las viejas, que tenían una por post.
 * Devuelve null cuando la conversación no es de Comentarios.
 */
async function commentThreadConversationIds(
  organizationId: string,
  conversationId: string
): Promise<string[] | null> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.conversation.id,
      identity: schema.contact.waIdentity,
    })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.isTest, false),
        eq(schema.conversation.channel, "comments")
      )
    );
  const target = rows.find((r) => r.id === conversationId);
  if (!target) return null;
  if (!parseCommentIdentity(target.identity)) return [conversationId];
  const key = commentGroupKey(target.identity);
  const ids = rows
    .filter((r) => commentGroupKey(r.identity) === key)
    .map((r) => r.id);
  return ids.length ? ids : [conversationId];
}

/** Elimina un hilo y sus mensajes; archivar su contacto es una operación aparte. */
export async function deleteConversation(
  organizationId: string,
  conversationId: string,
  access?: { userId: string; admin: boolean }
): Promise<string[] | null> {
  const row = await getConversation(organizationId, conversationId, access);
  if (!row) return null;
  const conversationIds = await commentThreadConversationIds(organizationId, conversationId) ?? [conversationId];
  await getDb().delete(schema.conversation).where(
    scoped(
      schema.conversation.organizationId,
      organizationId,
      inArray(schema.conversation.id, conversationIds)
    )
  );
  return conversationIds;
}

export async function listMessages(
  organizationId: string,
  conversationId: string,
  since?: Date
) {
  await ensureReadSchema();
  const db = getDb();
  // El hilo de comentarios es de la persona: se cargan también los mensajes
  // de sus conversaciones viejas (una por post) para que la vista muestre la
  // historia completa aunque la fila abierta sea la más reciente.
  const groupIds = await commentThreadConversationIds(organizationId, conversationId);
  const messageWhere = scoped(
    schema.message.organizationId,
    organizationId,
    groupIds
      ? inArray(schema.message.conversationId, groupIds)
      : eq(schema.message.conversationId, conversationId),
    since ? gt(schema.message.createdAt, since) : undefined
  );

  // Los canales normales no necesitan consultar `social_comment`. Mantener
  // este camino separado evita que un desfase de la migración opcional de
  // comentarios rompa WhatsApp, Messenger o cualquier otro hilo.
  if (!groupIds) {
    const query = db
      .select({ message: schema.message, media: schema.mediaAsset })
      .from(schema.message)
      .leftJoin(
        schema.mediaAsset,
        eq(schema.message.mediaAssetId, schema.mediaAsset.id)
      )
      .where(messageWhere)
      // Manda la hora que se enseña en la burbuja, no la de llegada: un
      // mensaje que Meta entregó tarde quedaba debajo de uno posterior.
      .orderBy(
        sql`coalesce(${schema.message.waTimestamp}, ${schema.message.createdAt})`,
        schema.message.createdAt
      );
    const [rows, scheduled] = await Promise.all([
      query,
      scheduledMessageIds(organizationId, conversationId),
    ]);
    return rows.map((row) => ({
      ...row,
      comment: null,
      scheduled: scheduled.has(row.message.id),
    }));
  }

  const rows = await db
    .select({
      message: schema.message,
      media: schema.mediaAsset,
      // El comentario dueño del mensaje: el id de plataforma del mensaje
      // entrante es el mismo `external_comment_id`. Es lo que permite pintar
      // la publicación y el autor sin volver a pegar el caption en el texto.
      comment: schema.socialComment,
    })
    .from(schema.message)
    .leftJoin(
      schema.mediaAsset,
      eq(schema.message.mediaAssetId, schema.mediaAsset.id)
    )
    .leftJoin(
      schema.socialComment,
      and(
        eq(schema.socialComment.organizationId, schema.message.organizationId),
        eq(schema.socialComment.externalCommentId, schema.message.providerMessageId)
      )
    )
    .where(
      scoped(
        schema.message.organizationId,
        organizationId,
        inArray(schema.message.conversationId, groupIds),
        since ? gt(schema.message.createdAt, since) : undefined
      )
    )
    // En comentarios manda la hora del comentario, no la de ingesta: un sync
    // tardío inserta varios a la vez y `created_at` los desordenaría.
    .orderBy(sql`coalesce(${schema.message.waTimestamp}, ${schema.message.createdAt})`);
  return rows.map((row) => ({ ...row, scheduled: false }));
}

/** Mensajes del chat que salieron de «Programar mensaje», no de una campaña. */
async function scheduledMessageIds(
  organizationId: string,
  conversationId: string
): Promise<Set<string>> {
  const rows = await getDb()
    .select({
      messageId: schema.broadcastRecipient.messageId,
      filters: schema.broadcastCampaign.filters,
    })
    .from(schema.broadcastRecipient)
    .innerJoin(
      schema.broadcastCampaign,
      eq(schema.broadcastCampaign.id, schema.broadcastRecipient.campaignId)
    )
    .where(
      scoped(
        schema.broadcastRecipient.organizationId,
        organizationId,
        eq(schema.broadcastRecipient.conversationId, conversationId),
        isNotNull(schema.broadcastRecipient.messageId)
      )
    );
  return new Set(
    rows.flatMap((row) =>
      row.messageId && isPersonalSend(row.filters) ? [row.messageId] : []
    )
  );
}

/**
 * Los comentarios viejos guardaron el caption de la publicación como prefijo
 * `sobre: …\n\n` dentro del texto. La lista sigue leyendo ese texto: aquí se
 * recorta para que el renglón muestre el comentario, no la cabecera repetida.
 * Los mensajes nuevos ya guardan solo el cuerpo.
 */
function cleanCommentPreview(channel: string, preview: string | null): string | null {
  if (channel !== "comments" || !preview) return preview;
  const split = preview.indexOf("\n\n");
  if (preview.startsWith("sobre: ") && split > 0) return preview.slice(split + 2);
  return preview;
}

export function serializeConversation(
  c: typeof schema.conversation.$inferSelect,
  contact: Pick<typeof schema.contact.$inferSelect, "id" | "name" | "phone" | "assignedUserId">,
  preview: string | null = null,
  stageName: string | null = null,
  channelAiEnabled = true,
  lastMessageDirection: "in" | "out" | null = null
): ConversationDto {
  // Ventana según el canal, no un supuesto de WhatsApp:
  // - google_business (sin ventana): siempre enviable.
  // - human_agent_tag (IG/Messenger): enviable dentro de 24 h, y
  //   también fuera con la etiqueta HUMAN_AGENT hasta 7 días.
  // - TikTok: 48 h sin etiqueta; WhatsApp: 24 h.
  const caps = capabilitiesFor(c.channel as Channel);
  const withinWindow = caps.windowMs === null
    ? true
    : isWindowOpenFor(c.lastInboundAt, caps.windowMs);
  const humanAgentMode =
    caps.windowMs !== null &&
    caps.outsideWindow === "human_agent_tag" &&
    !withinWindow &&
    isHumanAgentWindowOpen(c.lastInboundAt);
  const windowOpen = withinWindow || humanAgentMode;
  return {
    id: c.id,
    channel: c.channel as Channel,
    contact: { id: contact.id, name: contact.name, phone: contact.phone, assignedUserId: contact.assignedUserId },
    stageName,
    aiEnabled: c.aiEnabled,
    channelAiEnabled,
    handoffAt: c.handoffAt?.toISOString() ?? null,
    handoffReason: c.handoffReason,
    lastInboundAt: c.lastInboundAt?.toISOString() ?? null,
    lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
    lastMessageDirection,
    unreadCount: c.unreadCount,
    windowOpen,
    windowRemainingMs: caps.windowMs === null
      ? 0
      : windowRemainingMsFor(c.lastInboundAt, caps.windowMs),
    humanAgentMode,
    preview: cleanCommentPreview(c.channel, preview),
  };
}

export async function updateConversation(
  organizationId: string,
  conversationId: string,
  patch: { aiEnabled?: boolean; reactivate?: boolean; markRead?: boolean }
) {
  const db = getDb();
  // Apagar la IA deja al cliente en manos de una persona: se avisa. Solo cuenta
  // si estaba contestando; apagarla dos veces no avisa dos veces.
  if (patch.aiEnabled === false) {
    const turnedOff = await db
      .update(schema.conversation)
      .set({ aiEnabled: false, updatedAt: new Date() })
      .where(scoped(
        schema.conversation.organizationId,
        organizationId,
        and(eq(schema.conversation.id, conversationId), eq(schema.conversation.aiEnabled, true), isNull(schema.conversation.handoffAt))
      ))
      .returning({ id: schema.conversation.id });
    // Sin autor: también le llega a quien la apagó, que muchas veces es el único del equipo.
    if (turnedOff.length > 0) void recordEvent({ organizationId, type: "conversation.handoff", subject: { type: "conversation", id: conversationId }, data: { reason: "manual" }, actorUserId: null });
  }
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.aiEnabled !== undefined) set.aiEnabled = patch.aiEnabled;
  if (patch.reactivate) {
    set.handoffAt = null;
    set.handoffReason = null;
    set.aiEnabled = patch.aiEnabled ?? true;
  }
  if (patch.markRead) set.unreadCount = 0;

  // Marcar leído el hilo de una persona limpia también sus conversaciones
  // viejas por post; si no, al recargar reaparecería el contador sumado.
  // El abanico solo corre cuando de verdad se marca leído: con `markRead:
  // false` (lo que manda el MCP o cualquier cliente del API) se escribía el
  // `updatedAt` de TODA la hilera de un hilo sin limpiar nada.
  const markReadIds =
    patch.markRead === true
      ? await commentThreadConversationIds(organizationId, conversationId)
      : null;

  await db
    .update(schema.conversation)
    .set(set)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        markReadIds
          ? inArray(schema.conversation.id, markReadIds)
          : eq(schema.conversation.id, conversationId)
      )
    );
  const [updated] = await db
    .select()
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.id, conversationId)
      )
    )
    .limit(1);
  return updated ?? null;
}
