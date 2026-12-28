"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { isApplePhone } from "@/lib/push-client";

type Kind = "iphone" | "android" | "computadora";
const GUIDES: Record<Kind, { title: string; steps: string[]; help: string }> = {
  iphone: {
    title: "iPhone o iPad",
    steps: [
      "Abre el CRM en Safari. Necesitas iOS 16.4 o más reciente.",
      "Toca el botón Compartir (el cuadro con una flecha hacia arriba). Si no lo ves, toca los tres puntos «•••» y ahí aparece.",
      "Elige «Agregar a inicio», deja el nombre «ARVEO CRM» y confirma. Es el que sale en cada aviso. Si no sale, baja en la lista o toca «Ver más».",
      "Cierra Safari y abre ARVEO CRM desde el icono nuevo de tu pantalla de inicio. Puede pedirte entrar otra vez.",
      "Vuelve a esta misma pantalla, toca «Activar notificaciones» y elige «Permitir».",
      "Toca «Enviar una prueba» para comprobar que llega.",
    ],
    help: "Si no suena: Ajustes del iPhone → Notificaciones → ARVEO CRM → Permitir notificaciones, y revisa que no esté en No molestar.",
  },
  android: {
    title: "Android",
    steps: [
      "Abre el CRM en Chrome y entra a esta pantalla.",
      "Toca «Activar notificaciones» y elige «Permitir».",
      "Toca «Enviar una prueba» para comprobar que llega.",
      "Si quieres el icono en tu pantalla: menú de tres puntos → «Agregar a la pantalla principal».",
    ],
    help: "Si no suena: Ajustes del teléfono → Notificaciones → Chrome o Arveo, y revisa que el ahorro de batería no lo detenga.",
  },
  computadora: {
    title: "Computadora",
    steps: [
      "Abre el CRM en Chrome, Edge, Firefox o Safari y entra a esta pantalla.",
      "Toca «Activar notificaciones» y elige «Permitir».",
      "Toca «Enviar una prueba» para comprobar que llega.",
    ],
    help: "Si no aparece: revisa que Windows o la Mac permitan las notificaciones de ese navegador.",
  },
};

/** Los pasos para recibir avisos, con el aparato de quien mira ya abierto. */
export function PushGuide({ open }: { open: boolean }) {
  const [mine, setMine] = useState<Kind | null>(null);
  useEffect(() => { setMine(isApplePhone() ? "iphone" : /Android/.test(navigator.userAgent) ? "android" : "computadora"); }, []);
  if (!mine) return null;
  return (
    <section aria-label="Cómo activar las notificaciones">
      <h2 className="font-semibold">Cómo activar las notificaciones</h2>
      <p className="mb-2 text-sm text-text-2">Se activan una vez en cada aparato. Cada persona lo hace en el suyo, con su cuenta.</p>
      <div className="divide-y rounded-lg border bg-card">
        {(Object.keys(GUIDES) as Kind[]).map((kind) => (
          <details key={kind} className="group" open={open && kind === mine} data-push-guide={kind}>
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold [&::-webkit-details-marker]:hidden">
              {GUIDES[kind].title}<ChevronDown className="h-5 w-5 shrink-0 text-text-2 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-3 px-4 pb-4 text-sm">
              <ol className="list-decimal space-y-2 pl-5 marker:font-semibold">{GUIDES[kind].steps.map((step) => <li key={step} className="pl-1">{step}</li>)}</ol>
              <p className="text-text-2">{GUIDES[kind].help}</p>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
