import { publicMessage } from "@/lib/public-error";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { backupActionSchema } from "@/lib/admin-backups";
import {
  cancelQueuedBackupJob,
  enqueueBackupJob,
  enqueueRestoreTestJob,
  getBackupOverview,
  saveBackupSettings,
  testBackupConnection,
  NotOperatorError,
  requireOperator,
} from "@/server/backups/service";
import { backupConsentUrl } from "@/server/backups/google-auth";
import { openBackupOAuthState } from "@/server/backups/oauth-state";

export const dynamic = "force-dynamic";

function backupHttpError(cause: unknown): Response {
  const message = publicMessage(cause, "No se pudo completar la operación de respaldo.");
  if (cause instanceof NotOperatorError) return apiError(403, "not_instance_owner", message);
  return apiError(422, "backup_operation_failed", message);
}

export const GET = withOwner(async () => {
  try {
    return Response.json(await getBackupOverview(), { headers: { "cache-control": "no-store" } });
  } catch (cause) {
    return backupHttpError(cause);
  }
});

export const POST = withOwner(async (session, req: Request) => {
  const parsed = await parseBody(req, backupActionSchema);
  if (!parsed.ok) return parsed.response;
  const action = parsed.data;
  try {
    if (action.action === "start_oauth") {
      await requireOperator(session.userId);
      const { clientId, clientSecret } = action;
      const { state, setCookie } = openBackupOAuthState(session.userId, { clientId, clientSecret });
      return Response.json({ url: backupConsentUrl({ clientId, state }) }, { headers: { "set-cookie": setCookie } });
    }
    if (action.action === "save_settings") {
      const { action: _ignored, ...settings } = action;
      return Response.json(await saveBackupSettings(session.userId, settings));
    }
    if (action.action === "test_connection") {
      return Response.json(await testBackupConnection(session.userId));
    }
    if (action.action === "create_backup") {
      return Response.json(await enqueueBackupJob(session.userId, "manual"), { status: 202 });
    }
    if (action.action === "test_restore") {
      return Response.json(await enqueueRestoreTestJob(session.userId, action.runId), { status: 202 });
    }
    return Response.json(await cancelQueuedBackupJob(session.userId, action.jobId));
  } catch (cause) {
    return backupHttpError(cause);
  }
});
