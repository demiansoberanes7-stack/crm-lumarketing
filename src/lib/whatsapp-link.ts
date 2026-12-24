/** Enlace que abre un chat de WhatsApp con ese número. Vacío si no alcanza a ser un teléfono. */
export function whatsappLink(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  if (digits.length === 10) return `https://wa.me/52${digits}`;
  // México dejó de usar el 1 después del 52.
  return `https://wa.me/${digits.replace(/^521(?=\d{10}$)/, "52")}`;
}
