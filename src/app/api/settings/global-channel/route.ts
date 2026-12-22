import { z } from "zod";
import { parseBody } from "@/lib/api";
import { withPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { createChannel, listChannels } from "@/server/global-channel/service";

export const dynamic = "force-dynamic";

export const GET = withPrimaryInstanceAdmin(async (session) =>
  Response.json({ channels: await listChannels(session.organizationId) })
);

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  siteUrl: z.url({ protocol: /^https?$/, error: "Escribe la dirección completa, con https://" }).max(1024)
    .transform((value) => new URL(value).origin),
  password: z.string().min(10, "La contraseña necesita al menos 10 caracteres").max(128).optional(),
}).strict();

export const POST = withPrimaryInstanceAdmin(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  return Response.json(await createChannel(session, body.data), {
    status: 201,
    headers: { "cache-control": "no-store" },
  });
});
