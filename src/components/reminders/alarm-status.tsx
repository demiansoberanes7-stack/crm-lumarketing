"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BellRing, Square } from "lucide-react";
import { request } from "@/components/notifications/api";
import { Button } from "@/components/ui/button";
import { startAlarm } from "@/lib/alarm-sound";
import type { PushDevice } from "@/lib/notifications/push";

const TEST_MS = 5_000;

/** Dice si la alarma llegará al celular y deja oír el timbre antes de confiar en él. */
export function AlarmStatus() {
  const [phone, setPhone] = useState<boolean | null>(null);
  const [testing, setTesting] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    void request<{ devices: PushDevice[] }>("/api/notifications/push").then((result) => {
      // Sin respuesta (o con los avisos al celular apagados) no se afirma nada.
      if (result.ok) setPhone(result.data.devices.some((device) => device.kind === "movil" && device.status === "activa"));
    });
    return () => { window.clearTimeout(timer.current); stop.current?.(); };
  }, []);

  const quiet = () => { window.clearTimeout(timer.current); stop.current?.(); stop.current = null; setTesting(false); };
  const test = () => {
    stop.current = startAlarm(TEST_MS);
    setTesting(true);
    timer.current = window.setTimeout(quiet, TEST_MS);
  };

  return (
    <div data-alarm-status={phone === null ? "" : phone ? "activo" : "sin-celular"} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 sm:p-4">
      <p className="min-w-0 flex-1 basis-56 text-sm text-text-2">
        {phone === false ? <><span className="font-medium text-warning-text">Tu celular no tiene los avisos activados.</span> Con el CRM cerrado no va a sonar.</> : "Suenan como alarma hasta que los atiendas."}
      </p>
      <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1 max-md:[&>*]:justify-center max-md:[&>*]:whitespace-nowrap max-md:[&>*]:px-2">
        {phone === false ? <Link href="/notificaciones?seccion=dispositivos" className="inline-flex h-9 items-center rounded-lg border border-border-strong px-4 text-sm font-semibold hover:border-foreground max-md:h-11">Activar en mi celular</Link> : null}
        <Button type="button" variant="outline" className="max-md:h-11" onClick={testing ? quiet : test}>{testing ? <Square className="h-4 w-4" aria-hidden /> : <BellRing className="h-4 w-4" aria-hidden />}{testing ? "Detener" : "Probar timbre"}</Button>
      </div>
    </div>
  );
}
