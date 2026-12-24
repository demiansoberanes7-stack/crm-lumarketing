import { UnifiedInbox } from "@/components/inbox/unified-inbox";
import { CHANNEL_ORDER } from "@/lib/channels";
import { requireSession } from "@/lib/auth/session";
import { enabledChannels } from "@/server/channels/enabled";
import { EMPTY_NAV_PREFERENCES } from "@/config/nav";
import { getNavPreferences } from "@/server/nav-preferences";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  /**
   * 014 — Qué bandejas existen se decide en el servidor, no mirando los datos.
   * Si se dedujera de las conversaciones cargadas, la marca de canal aparecería
   * y desaparecería sola: una instancia con Instagram encendido pero sin DMs
   * todavía se vería como una instancia de un solo canal, y el primer mensaje
   * repintaría la lista entera.
   *
   * La fila de bandejas pinta los canales encendidos y visibles para esta
   * organización; los que el dueño ocultó en Ajustes o están apagados en el
   * despliegue no aparecen (cómo encenderlos se explica en Ajustes → Conexiones).
   */
  const session = await requireSession();
  const prefs = await getNavPreferences(session.organizationId).catch(() => EMPTY_NAV_PREFERENCES);
  const enabled = enabledChannels();
  const channels = CHANNEL_ORDER.filter((c) => !prefs.hiddenInboxChannels.includes(c));
  const active = channels.filter((c) => enabled.has(c));

  return <UnifiedInbox
    channels={channels}
    enabledChannels={active}
    showEmail={!prefs.hiddenInboxChannels.includes("email")}
    cacheScope={`${session.organizationId}:${session.userId}`}
  />;
}
