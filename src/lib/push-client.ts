import { request } from "@/components/notifications/api";
import type { PushDevice } from "@/lib/notifications/push";

export type PushState = "cargando" | "no-compatible" | "sin-https" | "instalar" | "negado" | "sin-configurar" | "vencida" | "activa" | "error";

export const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Qué puede hacer este navegador de verdad, preguntándole a él y no por su nombre. */
export function browserLimit(): Extract<PushState, "no-compatible" | "sin-https" | "instalar" | "negado"> | null {
  if (!window.isSecureContext) return "sin-https";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    // En iPhone la función solo aparece cuando el CRM está en la pantalla de inicio.
    return isApplePhone() && !isInstalled() ? "instalar" : "no-compatible";
  }
  return Notification.permission === "denied" ? "negado" : null;
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
const encode = (buffer: ArrayBuffer | null) => buffer ? btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "";

/** Reutiliza el proceso que ya guarda la copia del CRM; sin ella, uno que solo atiende avisos. */
async function registration(): Promise<ServiceWorkerRegistration> {
  const current = await navigator.serviceWorker.getRegistration("/");
  if (!current) await navigator.serviceWorker.register("/sw.js?solo-avisos", { updateViaCache: "none" });
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("El navegador no terminó de prepararse. Cierra y abre el CRM, e intenta otra vez.")), 15_000)),
  ]);
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration("/"))?.pushManager?.getSubscription() ?? null;
}

const send = (subscription: PushSubscription, replaces?: string) => {
  const { endpoint, keys } = subscription.toJSON();
  return request<{ device: PushDevice }>("/api/notifications/push", "POST", { endpoint, keys, replaces });
};

/** Llamar solo desde un toque: los navegadores ignoran el permiso pedido sin que nadie lo pida. */
export async function activatePush(publicKey: string): Promise<{ ok: true; device: PushDevice } | { ok: false; message: string }> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, message: permission === "denied" ? "El teléfono no dio permiso. Puedes cambiarlo en sus ajustes." : "Cerraste la pregunta sin responder. Toca otra vez y elige «Permitir»." };
  try {
    const ready = await registration();
    let subscription = await ready.pushManager.getSubscription();
    // Si el servidor cambió de clave, la suscripción anterior ya no sirve.
    if (subscription && encode(subscription.options.applicationServerKey) !== publicKey) { await subscription.unsubscribe(); subscription = null; }
    subscription ??= await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const result = await send(subscription);
    if (result.ok) return { ok: true, device: result.data.device };
    await subscription.unsubscribe().catch(() => undefined);
    return result;
  } catch (error) {
    return { ok: false, message: error instanceof Error && error.message.startsWith("El navegador") ? error.message : "El navegador no pudo activar los avisos. Revisa tu conexión e intenta otra vez." };
  }
}

/** Al salir, este aparato deja de recibir los avisos de quien salió. Antes de cerrar la sesión. */
export async function forgetThisDevice(): Promise<void> {
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  await request("/api/notifications/push", "DELETE", { endpoint: subscription.endpoint });
  await subscription.unsubscribe().catch(() => undefined);
}

/** Si este aparato ya estaba activo para esta persona, confirma que sigue ahí. Nunca activa por su cuenta. */
export async function keepAlive(): Promise<void> {
  if (browserLimit() || Notification.permission !== "granted") return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  const known = await request<{ here: string | null }>("/api/notifications/push/here", "POST", { endpoint: subscription.endpoint });
  if (known.ok && known.data.here) await send(subscription);
}
