/** Conversación con `public/sw.js`, que guarda la copia del CRM en el dispositivo. */

/** Lo escrito durante una caída, esperando a que la persona decida enviarlo. */
export type PendingWrite = {
  id: string;
  at: number;
  label: string;
  summary: string;
  /** El servidor se cayó a medio guardar: quizá sí alcanzó a guardarse. */
  doubtful: boolean;
  error: string | null;
};

export type DeviceMessage =
  | { type: "state"; downSince: number | null }
  | { type: "copy"; missingLastSave?: boolean }
  | { type: "write-failed"; kept: boolean; doubtful: boolean }
  | { type: "pending" };

const REPLY_TIMEOUT_MS = 10_000;
/** Reenviar un archivo puede tardar; aquí no se da por perdido tan pronto. */
const SEND_TIMEOUT_MS = 120_000;

/** `null` si este navegador no tiene copia activa o no contestó. */
export async function askDevice<T>(message: Record<string, unknown>, timeout = REPLY_TIMEOUT_MS): Promise<T | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
  const worker = registration?.active;
  if (!worker) return null;
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (value: T | null) => {
      clearTimeout(timer);
      port1.close();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeout);
    port1.onmessage = (event) => finish(event.data as T | null);
    worker.postMessage(message, [port2]);
  });
}

export const pendingWrites = async () => (await askDevice<PendingWrite[]>({ type: "pending" })) ?? [];
export const sendPendingWrite = (id: string) =>
  askDevice<{ ok: boolean; error?: string }>({ type: "send", id }, SEND_TIMEOUT_MS);
export const discardPendingWrite = (id: string) => askDevice<true>({ type: "discard", id });
export const wipeDevice = () => askDevice<true>({ type: "wipe" });
export const hasDeviceCopy = async (url: string) => (await askDevice<boolean>({ type: "has-copy", url })) === true;
