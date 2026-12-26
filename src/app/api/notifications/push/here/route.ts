import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { withPush } from "@/server/notifications/push-http";
import { deviceAt } from "@/server/notifications/push";

/** ¿Cuál de mis dispositivos es este? Va en el cuerpo: la dirección es privada y las URL quedan en registros. */
export const POST = withPush(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, z.object({ endpoint: z.string().url().max(2000) }));
  return body.ok ? Response.json({ here: await deviceAt(session, body.data.endpoint) }) : body.response;
}));
