import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  deleteGoogleCredentials,
  getBusinessGoogleCredentials,
  setGoogleTasksSync,
} from "@/server/agenda/connectors/google-credentials";
import { getInstanceGoogleApp } from "@/server/agenda/google-app";
import { syncPendingTasks } from "@/server/agenda/tasks-sync";

export const dynamic = "force-dynamic";

/**
 * 015 — La conexión de Google Calendar DEL NEGOCIO.
 *
 * Esta pantalla es siempre `user_id IS NULL`: el calendario contra el que
 * reservan los clientes y con el que los conectores crean los enlaces de Meet.
 * El calendario personal de cada miembro vive en `/api/settings/google/personal`
 * y jamás se escribe desde aquí —por eso ninguna ruta de esta ficha acepta un
 * `userId` venido del body.
 *
 * Conectar es siempre autorizar en Google (`oauth/start`): aquí no se escriben
 * credenciales a mano y ningún secreto sale hacia el navegador.
 */

export const GET = withOwner(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const [creds, app] = await Promise.all([
    getBusinessGoogleCredentials(session.organizationId),
    getInstanceGoogleApp(),
  ]);
  return Response.json({
    connection: creds && { status: creds.status, calendarId: creds.calendarId },
    syncTasks: creds?.syncTasks ?? false,
    // Un negocio que conectó con su propia app puede renovar el permiso con ella
    // aunque la instancia todavía no tenga la suya.
    canConnect: Boolean(app ?? creds),
  });
});

/** Desconectar el negocio revoca SU token en Google; no toca los personales. */
export const DELETE = withOwner(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  await deleteGoogleCredentials(session.organizationId, null);
  return Response.json({ ok: true });
});

const syncSchema = z.object({ syncTasks: z.boolean() });

/**
 * Enciende o apaga la sincronización de Pendientes y tareas de proyecto.
 * Quien ya conectó no debe volver a autorizar solo por mover un interruptor.
 */
export const PATCH = withOwner(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, syncSchema);
  if (!body.ok) return body.response;
  const creds = await getBusinessGoogleCredentials(session.organizationId);
  if (!creds) return apiError(409, "google_not_connected", "Conecta Google antes de sincronizar tareas");
  await setGoogleTasksSync(session.organizationId, body.data.syncTasks, null);
  // Al encenderlo, las tareas que ya tenían fecha se suben de inmediato; si no,
  // el dueño tendría que editarlas una por una para que aparecieran.
  const backfilled = body.data.syncTasks
    ? await syncPendingTasks(session.organizationId)
    : { synced: 0, failed: 0 };
  return Response.json({ syncTasks: body.data.syncTasks, backfilled });
});
