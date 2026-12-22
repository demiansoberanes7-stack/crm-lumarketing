import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import { whatsappProvider } from "@/server/whatsapp/provider";
import { getWhatsappZernio } from "@/server/whatsapp/zernio-credentials";

/**
 * Número público, en dígitos, del WhatsApp que atiende la web: el conectado en la
 * instancia principal. `null` si no hay o si el proveedor no informa su número
 * (WAHA); el sitio usa entonces su enlace de respaldo.
 */
export async function channelWhatsapp(organizationId: string): Promise<string | null> {
  const provider = await whatsappProvider(organizationId);
  let display: string | null | undefined;
  if (provider === "zernio") display = (await getWhatsappZernio(organizationId))?.displayPhone;
  if (provider === "meta") display = (await getCredentialsByOrg(organizationId))?.displayPhoneNumber;
  const digits = (display ?? "").replace(/\D/g, "");
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}
