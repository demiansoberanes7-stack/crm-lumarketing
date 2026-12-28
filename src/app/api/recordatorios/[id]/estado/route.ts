import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { reminderResponse } from "@/server/reminders/http";
import { completeReminder, setReminderActive, snoozeReminder } from "@/server/reminders/service";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  /** `at`: la vez que la persona tenía a la vista. */
  z.object({ action: z.enum(["hecho", "posponer"]), at: z.iso.datetime() }),
  z.object({ action: z.enum(["pausar", "reanudar"]) }),
]);

export const POST = withAuth(async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const { data } = body;
  return reminderResponse(async () => {
    if (!("at" in data)) return setReminderActive(session, id, data.action === "reanudar");
    const attend = data.action === "hecho" ? completeReminder : snoozeReminder;
    return { changed: await attend(session, id, new Date(data.at)) };
  });
});
