import type { ModuleKey, Priority } from "@/lib/notifications/catalog";

export type NotificationItem = {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  module: ModuleKey;
  priority: Priority;
  occurrences: number;
  readAt: string | null;
  deliveredAt: string;
  scope: "empresa" | "plataforma";
};

/** Respuesta o el mensaje de error que dio el servidor. */
export async function request<T>(url: string, method = "GET", body?: unknown): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  const response = await fetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => null);
  const data = (await response?.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (response?.ok && data) return { ok: true, data };
  return { ok: false, message: data?.error?.message ?? (response ? "No se pudo completar. Intenta otra vez." : "Sin conexión con el CRM. Intenta otra vez.") };
}

/** «hace 5 min», y la fecha completa cuando ya pasó un día. */
export function when(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  if (minutes < 1440) return `hace ${Math.floor(minutes / 60)} h`;
  return new Date(iso).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
