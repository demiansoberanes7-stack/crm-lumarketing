import { withAuth } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { googleFetch } from "@/server/agenda/connectors/google";
import { peekGoogleCredentials } from "@/server/agenda/connectors/google-credentials";

export const dynamic = "force-dynamic";

/** Calendarios donde esa cuenta puede escribir. `null` = la conexión es anterior y no dio permiso para verlos: se sigue escribiendo a mano. */
export const GET = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const personal = new URL(req.url).searchParams.get("scope") === "personal";
  if (!personal && session.role !== "owner") return Response.json({ calendars: null });
  const creds = await peekGoogleCredentials(session.organizationId, personal ? session.userId : null);
  if (!creds) return Response.json({ calendars: null });
  try {
    const data = (await googleFetch(creds, "/users/me/calendarList?minAccessRole=writer&maxResults=250")) as { items?: { id?: string; summary?: string; summaryOverride?: string; timeZone?: string; primary?: boolean }[] };
    return Response.json({ calendars: (data.items ?? []).flatMap((item) => (item.id ? [{ id: item.primary ? "primary" : item.id, name: item.summaryOverride || item.summary || item.id, timeZone: item.timeZone ?? null }] : [])) });
  } catch { return Response.json({ calendars: null }); }
});
