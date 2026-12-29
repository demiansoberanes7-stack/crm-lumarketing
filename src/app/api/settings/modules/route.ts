import { z } from "zod";
import { apiError, withOwner } from "@/lib/api";
import { ADVISOR_SETTINGS_MODULES, NAV, NAV_FOOTER } from "@/config/nav";
import { isInboxTab, type InboxTab } from "@/lib/channels";
import {
  getNavPreferences,
  saveNavPreferences,
} from "@/server/nav-preferences";
import { forgetDashboard } from "@/server/dashboard/query";

export const dynamic = "force-dynamic";

const VALID_HREFS = new Set([...NAV, ...NAV_FOOTER, ...ADVISOR_SETTINGS_MODULES].map((item) => item.href));

const preferencesSchema = z.object({
  hidden: z.array(z.string()).max(50),
  labels: z.record(z.string(), z.string().max(60)).refine(
    (labels) => Object.keys(labels).every((href) => VALID_HREFS.has(href)),
    "Módulo desconocido"
  ),
  hideSectionLabels: z.boolean(),
  hiddenInboxChannels: z.array(z.custom<InboxTab>(isInboxTab)).max(20).optional(),
  roleVisibility: z.record(z.string(), z.enum(["all", "admin", "member"])).refine(
    (values) => Object.keys(values).every((href) => VALID_HREFS.has(href) && href !== "/settings"),
    "Módulo desconocido"
  ).optional(),
  devices: z.record(z.string(), z.enum(["mobile", "desktop"])).refine(
    (values) => Object.keys(values).every((href) => VALID_HREFS.has(href) && href !== "/settings"),
    "Módulo desconocido"
  ).optional(),
});

export const GET = withOwner(async (session) => {
  return Response.json({ preferences: await getNavPreferences(session.organizationId) });
});

export const PATCH = withOwner(async (session, req: Request) => {
  if (session.role !== "owner") {
    return apiError(403, "forbidden", "Solo el propietario puede configurar los módulos.");
  }
  const body = await preferencesSchema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) {
    return apiError(422, "invalid_preferences", "Configuración de módulos inválida.");
  }
  const current = await getNavPreferences(session.organizationId);
  await saveNavPreferences(session.organizationId, {
    hidden: body.data.hidden.filter((href) => VALID_HREFS.has(href)),
    labels: body.data.labels,
    hideSectionLabels: body.data.hideSectionLabels,
    hiddenInboxChannels: body.data.hiddenInboxChannels ?? current.hiddenInboxChannels,
    roleVisibility: body.data.roleVisibility ?? current.roleVisibility,
    devices: body.data.devices ?? current.devices,
  });
  // Sus contadores dependen de los canales visibles.
  forgetDashboard(session.organizationId);
  return Response.json({ ok: true });
});
