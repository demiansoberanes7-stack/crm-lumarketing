/**
 * Cambia el negocio activo y abre su Inicio. `null` regresa al negocio propio.
 * Recarga completa: nada del negocio anterior debe quedar en pantalla ni en memoria.
 */
export async function switchBusiness(organizationId: string | null): Promise<string | null> {
  const response = await fetch("/api/settings/organizations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ organizationId }),
  }).catch(() => null);
  if (response?.ok) {
    window.location.assign("/inicio");
    return null;
  }
  const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
  return data?.error?.message ?? "No se pudo cambiar de negocio. Revisa tu conexión.";
}
