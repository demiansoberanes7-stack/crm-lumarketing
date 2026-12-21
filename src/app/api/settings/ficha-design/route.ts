import { z } from "zod";
import { parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { getBusinessSettings, saveBusinessSettings } from "@/server/business-settings";

export const dynamic = "force-dynamic";

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const text = (max: number) => z.string().max(max);

const schema = z.object({
  headerText: text(120).optional(),
  subtitle: text(160).optional(),
  cta: text(120).optional(),
  flyerTagline: text(120).optional(),
  footer: text(160).optional(),
  notice: text(500).optional(),
  primaryColor: color.optional(),
  secondaryColor: color.optional(),
  backgroundColor: color.optional(),
  textColor: color.optional(),
  headerColor: color.optional(),
  labelColor: color.optional(),
  buttonColor: color.optional(),
  showPrice: z.boolean().optional(),
  showLocation: z.boolean().optional(),
  showRooms: z.boolean().optional(),
  showBathrooms: z.boolean().optional(),
  showParking: z.boolean().optional(),
  showSurface: z.boolean().optional(),
  showFinancing: z.boolean().optional(),
  showDescription: z.boolean().optional(),
  showAdvisor: z.boolean().optional(),
  showPhone: z.boolean().optional(),
  showLogo: z.boolean().optional(),
  showCode: z.boolean().optional(),
  showPhotos: z.boolean().optional(),
});

export const GET = withPermission("settings:access", async (session) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/ficha");
  if (blocked) return blocked;
  const settings = await getBusinessSettings(session.organizationId);
  return Response.json({ design: settings.fichaDesign });
});

export const PUT = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/ficha");
  if (blocked) return blocked;
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const settings = await getBusinessSettings(session.organizationId);
  await saveBusinessSettings(session.organizationId, {
    ...settings,
    fichaDesign: { ...settings.fichaDesign, ...body.data },
  });
  return Response.json({ ok: true });
});
