"use client";

export class UploadError extends Error {
  /** `retry`: la falla fue de red o del servidor; el mismo archivo puede pasar al segundo intento. */
  constructor(message: string, readonly kind: "cancelled" | "rejected" | "retry") {
    super(message);
    this.name = "UploadError";
  }
}

/** Envía un formulario con avance real. `fetch` no informa cuánto ha subido; `XMLHttpRequest` sí, también en Safari. */
function send<T>(url: string, form: FormData, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new UploadError("Carga cancelada.", "cancelled"));
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    signal.addEventListener("abort", abort, { once: true });
    request.open("POST", url);
    request.responseType = "json";
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    request.onerror = () => reject(new UploadError("Se cortó la conexión.", "retry"));
    request.onabort = () => reject(new UploadError("Carga cancelada.", "cancelled"));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve(request.response as T);
      const message = (request.response as { error?: { message?: string } } | null)?.error?.message;
      const temporary = request.status >= 500 || request.status === 429 || request.status === 408;
      reject(new UploadError(message ?? "El servidor no pudo guardar el archivo.", temporary ? "retry" : "rejected"));
    };
    request.onloadend = () => signal.removeEventListener("abort", abort);
    request.send(form);
  });
}

/**
 * Sube con avance y cancelación. No repite sola una carga cortada: la respuesta
 * pudo perderse DESPUÉS de guardar, y repetir dejaría el archivo dos veces. El
 * botón «Reintentar» lo decide la persona, que ve la lista.
 */
export async function uploadForm<T>(url: string, form: FormData, options: { signal: AbortSignal; onProgress: (fraction: number) => void }): Promise<T> {
  options.onProgress(0);
  return send<T>(url, form, options.signal, options.onProgress);
}
