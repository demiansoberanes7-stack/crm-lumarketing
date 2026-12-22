import { parseBody, withOwner } from "@/lib/api";
import { backupActionSchema } from "@/lib/admin-backups";
import {
  backupHttpError,
  createVerifiedBackup,
  getBackupOverview,
  saveBackupConfig,
  testBackupConnection,
  testRestoreStaging,
} from "@/server/backups/service";

export const dynamic = "force-dynamic";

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
    if (action.action === "save_config") {
      const { action: _ignored, ...config } = action;
      return Response.json(await saveBackupConfig(session.userId, config));
    }
    if (action.action === "test_connection") {
      return Response.json(await testBackupConnection(session.userId));
    }
    if (action.action === "create_backup") {
      return Response.json(await createVerifiedBackup(session.userId, "manual"));
    }
    return Response.json(await testRestoreStaging(session.userId, action.runId));
  } catch (cause) {
    return backupHttpError(cause);
  }
});
