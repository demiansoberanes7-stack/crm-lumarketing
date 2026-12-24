/** Como `request` del resto del CRM, pero con el código: guardar distingue conflicto, permiso y falta de red. */
export async function call<T>(url: string, method = "GET", body?: unknown): Promise<{ status: number; data: T | null; message: string }> {
  const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }).catch(() => null);
  const data = await response?.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  return { status: response?.status ?? 0, data: response?.ok ? data : null, message: data?.error?.message ?? "Sin conexión con el CRM. Revisa tu internet." };
}

export function download(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name.replace(/[\\/:*?"<>|]/g, " ").trim() || "hoja";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
