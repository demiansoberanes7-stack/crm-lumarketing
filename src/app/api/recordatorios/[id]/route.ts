import { parseBody, withAuth } from "@/lib/api";
import { reminderSchema } from "@/lib/reminders";
import { reminderResponse } from "@/server/reminders/http";
import { deleteReminder, updateReminder } from "@/server/reminders/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth(async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, reminderSchema);
  if (!body.ok) return body.response;
  return reminderResponse(() => updateReminder(session, id, body.data));
});

export const DELETE = withAuth(async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  return reminderResponse(() => deleteReminder(session, id));
});
