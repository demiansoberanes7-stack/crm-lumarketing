"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { hasDeviceCopy } from "@/lib/device-cache";

const RELOADED_KEY = "crm.copia.recarga";
const RELOAD_EVERY_MS = 60_000;

export function ErrorRecovery({ reset }: { reset: () => void }) {
  // El servidor se cayó a media pantalla: si este dispositivo tiene una copia,
  // se enseña en lugar del error. Una vez por minuto, para no recargar en bucle.
  useEffect(() => {
    void hasDeviceCopy(window.location.pathname + window.location.search).then((copy) => {
      if (!copy) return;
      try {
        if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < RELOAD_EVERY_MS) return;
        sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
      } catch {
        return;
      }
      window.location.reload();
    });
  }, []);

  return (
    <section role="alert" className="flex min-h-[50dvh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold">No pudimos mostrar esta página</h1>
      <p className="max-w-md text-sm text-text-2">
        Ocurrió un error. Puedes volver a intentarlo o regresar al inicio.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={reset}>Reintentar</Button>
        {/* Full navigation discards the failed router tree rather than reusing it. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="inline-flex items-center rounded-full border border-border-strong px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Volver al inicio</a>
      </div>
    </section>
  );
}
