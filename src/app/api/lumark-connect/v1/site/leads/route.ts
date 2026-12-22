import { apiError } from "@/lib/api";
import { channelLeadSchema } from "@/lib/global-channel/lead";
import { readLimitedBody } from "@/lib/http/body";
import { registerChannelLead } from "@/server/global-channel/leads";
import { publicSiteRoute, siteOptions } from "@/server/global-channel/site";

export const dynamic = "force-dynamic";

const MAX_BYTES = 16 * 1024;

/** POST /api/lumark-connect/v1/site/leads: los dos formularios de la página. */
export const POST = publicSiteRoute({ name: "lead", perVisitor: 6, shared: 40 }, async (req, ctx) => {
  const raw = await readLimitedBody(req, MAX_BYTES);
  if (raw === null) return apiError(413, "too_large", "La solicitud es demasiado grande.");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return apiError(422, "invalid_body", "El body debe ser JSON válido");
  }
  // Campo invisible para personas: solo lo llena un robot, y no necesita saberlo.
  if (json && typeof json === "object" && "sitio_web" in json && json.sitio_web) {
    return Response.json({ ok: true }, { status: 201 });
  }
  const lead = channelLeadSchema.safeParse(json);
  if (!lead.success) return apiError(422, "invalid_body", "Revisa tu nombre, teléfono y correo.");
  const result = await registerChannelLead(ctx, lead.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true }, { status: 201 });
});

export const OPTIONS = siteOptions;
