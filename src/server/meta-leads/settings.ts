import { normalizeAccountId } from "@/server/ads/meta-insights";
import { deleteIntegration, getIntegration, saveIntegration } from "@/server/integrations";

export type MetaLeadsConfig = {
  pageId: string;
  pageName: string;
  /** Solo entran envíos posteriores a esta fecha (ISO). */
  since: string;
  /** null = recibe prospectos, pero no le reporta nada a Meta. */
  datasetId: string | null;
  datasetName: string | null;
};

/** Un solo token para métricas, formularios y reporte: el de la tarjeta de Meta Ads. */
export async function getMetaAccess(organizationId: string): Promise<{ token: string; adAccountId: string } | null> {
  const integration = await getIntegration(organizationId, "meta_ads");
  const { accessToken, adAccountId } = integration?.credentials ?? {};
  if (typeof accessToken !== "string" || !accessToken || typeof adAccountId !== "string" || !adAccountId) return null;
  return { token: accessToken, adAccountId: normalizeAccountId(adAccountId) };
}

export async function getMetaLeadsConfig(organizationId: string): Promise<MetaLeadsConfig | null> {
  const integration = await getIntegration(organizationId, "meta_leads");
  const config = integration?.credentials as Partial<MetaLeadsConfig> | undefined;
  if (!config?.pageId || !config.since) return null;
  return {
    pageId: config.pageId,
    pageName: config.pageName ?? config.pageId,
    since: config.since,
    datasetId: config.datasetId ?? null,
    datasetName: config.datasetName ?? null,
  };
}

export async function saveMetaLeadsConfig(organizationId: string, config: MetaLeadsConfig): Promise<void> {
  await saveIntegration(organizationId, "meta_leads", config);
}

export async function deleteMetaLeadsConfig(organizationId: string): Promise<void> {
  await deleteIntegration(organizationId, "meta_leads");
}
