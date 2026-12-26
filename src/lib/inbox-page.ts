import type { Channel } from "@/lib/channels";
import type { ConversationDto } from "@/lib/types";

/** Lo que el usuario eligió en la cabecera de la Bandeja. */
export type InboxFilters = {
  q: string;
  filter: "all" | "unread" | "waiting";
  channel: Channel | "all";
  stage: string;
  advisor: string;
};

export const INBOX_PAGE_SIZE = 40;
/** Máximo de chats por solicitud que acepta la ruta. */
export const INBOX_MAX_PAGE = 200;

/** `fecha|id`: se compara como texto y ordena igual que el servidor. */
export const sortKeyOf = (c: ConversationDto) => c.sortKey ?? `${c.lastMessageAt ?? ""}|${c.id}`;

export function inboxQuery(filters: InboxFilters, channels: readonly Channel[]): URLSearchParams {
  const params = new URLSearchParams({ channels: channels.join(",") });
  if (filters.q.trim()) params.set("q", filters.q.trim().slice(0, 200));
  if (filters.filter !== "all") params.set("filter", filters.filter);
  if (filters.channel !== "all") params.set("channel", filters.channel);
  if (filters.stage !== "all") params.set("stage", filters.stage);
  if (filters.advisor !== "all") params.set("advisor", filters.advisor);
  return params;
}

/** Une lo recién leído con lo ya cargado: gana lo nuevo, y `gone` se retira. */
export function mergeConversations(
  current: ConversationDto[],
  fresh: ConversationDto[],
  gone: readonly string[] = []
): ConversationDto[] {
  const byId = new Map(current.map((c) => [c.id, c]));
  for (const id of gone) byId.delete(id);
  for (const c of fresh) byId.set(c.id, c);
  return [...byId.values()].sort((a, b) => (sortKeyOf(a) < sortKeyOf(b) ? 1 : sortKeyOf(a) > sortKeyOf(b) ? -1 : 0));
}

/**
 * ¿Ya se cargó esta parte de la lista? Un chat viejo puede estar en memoria por
 * otro filtro; mostrarlo antes de llegar a su página dejaría un hueco invisible
 * entre él y los recientes.
 */
export const isWithinLoaded = (c: ConversationDto, cursor: string | null) =>
  cursor === null || sortKeyOf(c) >= cursor;
