import { apiError } from "@/lib/api";
import { ReminderError } from "./service";

/** Lo que la persona puede corregir se le dice; lo demás sigue su curso como error interno. */
export async function reminderResponse(run: () => Promise<unknown>, status = 200): Promise<Response> {
  try {
    return Response.json((await run()) ?? { ok: true }, { status });
  } catch (error) {
    if (error instanceof ReminderError) return apiError(error.status, error.status === 404 ? "not_found" : "invalid_reminder", error.message);
    throw error;
  }
}
