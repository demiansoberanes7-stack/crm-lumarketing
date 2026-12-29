import { whatsappNumber } from "@/lib/global-channel/settings";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import { whatsappProvider } from "@/server/whatsapp/provider";
import { getWhatsappZernio } from "@/server/whatsapp/zernio-credentials";
import type { GlobalChannelRow } from "./authorize";

/**
 * Número público, en dígitos, del WhatsApp que atiende la web. Manda el que se
 * escribió en «Contacto y redes»; sin él, el conectado en la instancia principal.
 * `null` si se escribió un enlace corto, si no hay ninguno o si el proveedor no
 * informa su número (WAHA): el sitio usa entonces su enlace general.
 */
export async function channelWhatsapp(
  { organizationId, settings }: Pick<GlobalChannelRow, "organizationId" | "settings">
): Promise<string | null> {
  const chosen = settings.contacto?.whatsapp;
  if (chosen) return whatsappNumber(chosen);
  const provider = await whatsappProvider(organizationId);
  let display: string | null | undefined;
  if (provider === "zernio") display = (await getWhatsappZernio(organizationId))?.displayPhone;
  if (provider === "meta") display = (await getCredentialsByOrg(organizationId))?.displayPhoneNumber;
  const digits = (display ?? "").replace(/\D/g, "");
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}
