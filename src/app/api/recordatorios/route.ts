import { parseBody, withAuth } from "@/lib/api";
import { reminderSchema } from "@/lib/reminders";
import { reminderResponse } from "@/server/reminders/http";
import { createReminder, listReminders } from "@/server/reminders/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, req: Request) =>
  Response.json(await listReminders(session, new URL(req.url).searchParams.get("equipo") === "1")));

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, reminderSchema);
  if (!body.ok) return body.response;
  return reminderResponse(async () => ({ id: await createReminder(session, body.data) }), 201);
});
