import type { SocialConnection } from "@/lib/social-posts";
import { deleteIntegration, getIntegration, saveIntegration } from "@/server/integrations";

/** Página y cuenta de Instagram donde se publica. El token es el de la tarjeta de Meta Ads. */
export async function getSocialConnection(organizationId: string): Promise<SocialConnection | null> {
  const saved = (await getIntegration(organizationId, "meta_social"))?.credentials as Partial<SocialConnection> | undefined;
  if (!saved?.pageId) return null;
  return {
    pageId: saved.pageId,
    pageName: saved.pageName ?? saved.pageId,
    instagramId: saved.instagramId ?? null,
    instagramName: saved.instagramName ?? null,
  };
}

export const saveSocialConnection = (organizationId: string, connection: SocialConnection) =>
  saveIntegration(organizationId, "meta_social", connection);

export const deleteSocialConnection = (organizationId: string) => deleteIntegration(organizationId, "meta_social");
