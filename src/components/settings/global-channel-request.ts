/** Petición del panel: devuelve los datos o el mensaje de error para mostrar. */
export async function request<T>(url: string, init?: RequestInit): Promise<{ data: T } | { error: string }> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res?.ok || !json) return { error: json?.error?.message ?? "No se pudo completar la operación." };
  return { data: json };
}
