import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { subscriptionSchema } from "@/lib/notifications/push";
import { withPush } from "@/server/notifications/push-http";
import { listDevices, pushKeys, registerDevice, removeDevice } from "@/server/notifications/push";

export const dynamic = "force-dynamic";

export const GET = withPush(withAuth(async (session) => {
  const [{ publicKey }, devices] = await Promise.all([pushKeys(), listDevices(session)]);
  return Response.json({ publicKey, devices });
}));

/** El dueño del dispositivo sale de la sesión, nunca de lo que mande el navegador. */
export const POST = withPush(withAuth(async (session, req: Request) => {
  if (session.visiting) return apiError(403, "visiting", "Estás de visita en este negocio. Activa los avisos desde el tuyo.");
  const body = await parseBody(req, subscriptionSchema);
  if (!body.ok) return body.response;
  const device = await registerDevice(session, body.data, req.headers.get("user-agent") ?? "");
  if (device === "endpoint") return apiError(422, "push_service", "Este navegador usa un servicio de avisos que el CRM no reconoce.");
  if (device === "limit") return apiError(422, "push_limit", "Ya tienes 10 dispositivos. Quita uno para agregar este.");
  return Response.json({ device }, { status: 201 });
}));

/** Al cerrar sesión: este navegador deja de recibir. */
export const DELETE = withPush(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, z.object({ endpoint: z.string().url().max(2000) }));
  if (!body.ok) return body.response;
  await removeDevice(session, body.data);
  return Response.json({ ok: true });
}));
