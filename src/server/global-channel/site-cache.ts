import type { GlobalChannelRow } from "./authorize";
import { globalInventory, globalTeam, type ChannelInstance } from "./inventory";

/** Copia breve de lo publicado: el sitio lo pide en cada visita. */
type SiteContent = { instances: ChannelInstance[]; team: Awaited<ReturnType<typeof globalTeam>> };

const TTL_MS = 30_000;
// En `globalThis` para que todas las rutas compartan la misma copia.
const store = globalThis as typeof globalThis & {
  __globalChannelSite?: Map<string, { at: number; content: Promise<SiteContent> }>;
};
const cache = (store.__globalChannelSite ??= new Map());

/** Tras cambiar la selección, la siguiente visita ya la ve. */
export function forgetSiteContent(channelId: string): void {
  cache.delete(channelId);
}

/** `onRefresh` corre solo cuando de verdad se leyó la base de datos. */
export function siteContent(
  channel: GlobalChannelRow,
  onRefresh: (content: SiteContent) => Promise<void>
): Promise<SiteContent> {
  const cached = cache.get(channel.id);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.content;
  const content = Promise.all([globalInventory(channel), globalTeam(channel)]).then(async ([instances, team]) => {
    await onRefresh({ instances, team });
    return { instances, team };
  });
  cache.set(channel.id, { at: Date.now(), content });
  content.catch(() => forgetSiteContent(channel.id));
  return content;
}
