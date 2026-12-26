import { z } from "zod";
import { apiError, parseBody, requireAdvisorSettingsModule, withAuth } from "@/lib/api";
import { archiveMessages } from "@/server/email/service";

export const dynamic = "force-dynamic";

const schema = z.object({
  accountId: z.string().min(1).max(255),
  archived: z.boolean(),
  /** Correos elegidos. */
  ids: z.array(z.string().min(1).max(255)).min(1).max(2000).optional(),
  /** Todo lo que sigue en el buzón, no solo lo que alcanza a verse. */
  all: z.literal(true).optional(),
  /** Deshacer: lo que se archivó en ese momento exacto. */
  at: z.string().datetime().optional(),
}).strict().refine((body) => [body.ids, body.all, body.at].filter(Boolean).length === 1, "Elige qué correos.")
  .refine((body) => !body.all || body.archived, "Devolver todo al buzón no está disponible.")
  .refine((body) => !body.at || !body.archived, "Ese momento solo sirve para deshacer.");

/** Solo aparta el correo dentro del CRM; en Hostinger o Gmail sigue donde estaba. */
export const POST = withAuth(async (session, req: Request) => {
  const denied = await requireAdvisorSettingsModule(session, "/settings/email");
  if (denied) return denied;
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const { accountId, archived, ids, at } = body.data;
  const result = await archiveMessages(session.organizationId, accountId, { archived, ids, at: at ? new Date(at) : undefined });
  return result.count || !ids ? Response.json(result) : apiError(404, "not_found", "Esos correos ya no están aquí.");
});
