import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { apiError, parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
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
  const tooLong = textOverLimit([
    { label: "El encabezado", value: body.data.headerText, max: PDF_TEXT_LIMITS.fichaHeader, previous: settings.fichaDesign.headerText },
    { label: "El subtítulo", value: body.data.subtitle, max: PDF_TEXT_LIMITS.fichaSubtitle, previous: settings.fichaDesign.subtitle },
    { label: "La llamada a la acción", value: body.data.cta, max: PDF_TEXT_LIMITS.fichaCta, previous: settings.fichaDesign.cta },
    { label: "La frase del volante", value: body.data.flyerTagline, max: PDF_TEXT_LIMITS.flyerTagline, previous: settings.fichaDesign.flyerTagline },
    { label: "El pie de página", value: body.data.footer, max: PDF_TEXT_LIMITS.fichaFooter, previous: settings.fichaDesign.footer },
    { label: "El aviso comercial", value: body.data.notice, max: PDF_TEXT_LIMITS.fichaNotice, previous: settings.fichaDesign.notice },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  await saveBusinessSettings(session.organizationId, {
    ...settings,
    fichaDesign: { ...settings.fichaDesign, ...body.data },
  });
  return Response.json({ ok: true });
});
