import { parseBody } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { socialTemplatesSchema } from "@/lib/social-posts";
import { socialRoute } from "@/server/social/http";
import { SocialError } from "@/server/social/service";
import { getSocialTemplates, saveSocialTemplates } from "@/server/social/settings";

export const dynamic = "force-dynamic";

export const GET = socialRoute(async (session, _req: Request) => ({ templates: await getSocialTemplates(session.organizationId) }));

export const PUT = socialRoute(async (session, req: Request) => {
  if (!canManageTeam(session.role)) throw new SocialError(403, "Solo administración puede cambiar las plantillas.");
  const body = await parseBody(req, socialTemplatesSchema);
  if (!body.ok) return body.response;
  await saveSocialTemplates(session.organizationId, body.data.templates);
  return body.data;
});
