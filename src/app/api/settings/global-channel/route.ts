import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { siteAddress } from "@/lib/global-channel/settings";
import { withPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { createChannel, listChannels } from "@/server/global-channel/service";

export const dynamic = "force-dynamic";

export const GET = withPrimaryInstanceAdmin(async (session) =>
  Response.json({ channels: await listChannels(session.organizationId) })
);

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  siteUrl: z.url({ protocol: /^https?$/, error: "Escribe la dirección completa, con https://" }).max(1024)
    .transform(siteAddress),
  password: z.string().min(10, "La contraseña necesita al menos 10 caracteres").max(128).optional(),
}).strict();

export const POST = withPrimaryInstanceAdmin(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const created = await createChannel(session, body.data);
  if (!created) return apiError(409, "duplicate_site", "Ese sitio ya tiene una conexión. Revócala antes de crear otra.");
  return Response.json(created, {
    status: 201,
    headers: { "cache-control": "no-store" },
  });
});
