/**
 * Reglas de atribución (docs/trazabilidad.md). Una sola definición para el
 * servidor y las pantallas.
 */
export const TRACKING_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
/** Identificadores de clic que ponen las plataformas en la dirección. */
export const CLICK_KEYS = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid"] as const;

/** Con qué certeza se conoce la campaña de un contacto. */
export type Evidence = "confirmada" | "parcial" | "desconocida";
export const EVIDENCE_LABELS: Record<Evidence, string> = {
  confirmada: "Confirmada",
  parcial: "Parcial",
  desconocida: "Desconocida",
};
export const EVIDENCE_NOTES: Record<Evidence, string> = {
  confirmada: "La plataforma entregó el número de la campaña.",
  parcial: "Hay un nombre de campaña, un anuncio o un clic, pero no el número de la campaña.",
  desconocida: "No llegó ningún dato de campaña. No se supone ninguno.",
};

export type TouchFacts = {
  campaignExternalId: string | null;
  campaignId: string | null;
  campaignName: string | null;
  utmCampaign: string | null;
  adExternalId: string | null;
  clickId: string | null;
};

export function evidenceOf(touch: TouchFacts): Evidence {
  if (touch.campaignExternalId || touch.campaignId) return "confirmada";
  return touch.campaignName || touch.utmCampaign || touch.adExternalId || touch.clickId ? "parcial" : "desconocida";
}

/** ¿Trae algo con qué señalar una campaña o un anuncio? */
export const hasCampaign = (touch: TouchFacts): boolean => evidenceOf(touch) !== "desconocida";

type Dated = TouchFacts & { id: string; occurredAt: Date };
const byDate = (a: Dated, b: Dated) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id);

/**
 * - Primer contacto: el toque más antiguo, tenga o no campaña.
 * - Último contacto: el más reciente antes de la venta (o el más reciente).
 * - Campaña que lo trajo: la del primer toque que señala una.
 * - Campaña del cierre: la del último toque con campaña antes de la venta.
 * No hay plazo de vencimiento: en bienes raíces una compra tarda meses.
 */
export function attributionOf<T extends Dated>(touches: T[], soldAt: Date | null = null) {
  const ordered = [...touches].sort(byDate);
  const before = soldAt ? ordered.filter((touch) => touch.occurredAt <= soldAt) : ordered;
  const withCampaign = before.filter(hasCampaign);
  return {
    first: ordered[0] ?? null,
    last: before.at(-1) ?? null,
    acquisition: withCampaign[0] ?? null,
    closing: withCampaign.at(-1) ?? null,
  };
}
