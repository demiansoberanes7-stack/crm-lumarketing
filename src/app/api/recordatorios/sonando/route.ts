import { withAuth } from "@/lib/api";
import { ringingReminders } from "@/server/reminders/alarm";

export const dynamic = "force-dynamic";

/** GET — recordatorios que deben sonar ahora. Sin copia en el dispositivo: una vieja sonaría de más. */
export const GET = withAuth(async (session) =>
  Response.json({ reminders: await ringingReminders(session) }, { headers: { "cache-control": "no-store" } }));
