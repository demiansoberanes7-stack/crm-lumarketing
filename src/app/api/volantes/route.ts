import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { FREE_FLYER_NAME_MAX, freeFlyerSheetSchema } from "@/lib/flyer/free";
import { businessFlyerLogo } from "@/server/flyers/logo";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { createFreeFlyer, listFreeFlyers } from "@/server/flyers/free";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(1).max(FREE_FLYER_NAME_MAX), designs: freeFlyerSheetSchema });

export const GET = withPermission("catalog:access", async (session) => {
  const [flyers, logo, branding, { companyName }] = await Promise.all([listFreeFlyers(session), businessFlyerLogo(session.organizationId), getBranding(session.organizationId), getBusinessSettings(session.organizationId)]);
  return Response.json({ flyers, business: { name: companyName || branding.name, logo } });
});

export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  return Response.json({ flyer: await createFreeFlyer(session, body.data) }, { status: 201 });
});
