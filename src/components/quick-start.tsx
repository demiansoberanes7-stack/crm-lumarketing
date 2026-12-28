"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Package, Share2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RegisterOptions, type RegisterOption } from "@/components/ui/register-options";
import type { NavPreferences } from "@/config/nav";
import { isFrontDoor, QUICK_START_KEY, quickActionsFor, type QuickActionId } from "@/lib/quick-start";

const COPY: Record<QuickActionId, Omit<RegisterOption<QuickActionId>, "id">> = {
  inventario: { icon: Package, label: "Agregar a inventario", description: "Captura una propiedad o un producto con sus fotos." },
  prospecto: { icon: UserPlus, label: "Agregar prospecto", description: "Guarda a una persona interesada para darle seguimiento." },
  compartir: { icon: Share2, label: "Compartir inventario", description: "Copia el enlace de tu página y mándalo." },
};

/**
 * Accesos rápidos al abrir el CRM. Salen una vez por pestaña y solo por la
 * puerta de entrada: quien llega con un enlace directo ya sabe a qué viene.
 */
export function QuickStart({ userName, role, navPreferences, agenda, landingEnabled }: {
  userName: string;
  role: string;
  navPreferences: NavPreferences;
  agenda: boolean;
  /** La página pública del inventario está encendida. */
  landingEnabled: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const actions = quickActionsFor({ role, navPreferences, agenda, landingEnabled });

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(QUICK_START_KEY)) return;
      window.sessionStorage.setItem(QUICK_START_KEY, "1");
    } catch {
      // Sin dónde anotarlo saldría en cada recarga: mejor no ofrecerlo.
      return;
    }
    if (isFrontDoor(window.location)) setOpen(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || actions.length === 0) return null;

  const pick = (id: QuickActionId) => {
    setOpen(false);
    router.push(actions.find((action) => action.id === id)!.href);
  };

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-start-title"
        data-quick-start
        onClick={(event) => event.stopPropagation()}
        className="sheet max-h-full w-full max-w-md overflow-y-auto rounded-2xl border bg-card p-5 shadow-xl outline-none sm:p-6"
      >
        <div className="sheet-head mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-text-2">Hola, {userName.trim().split(/\s+/)[0]}</p>
            <h2 id="quick-start-title" className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em]">¿Qué necesitas hacer?</h2>
          </div>
          <button type="button" aria-label="Cerrar" onClick={() => setOpen(false)} className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <RegisterOptions options={actions.map(({ id }) => ({ id, ...COPY[id] }))} onPick={pick} />
        <Button className="mt-5 h-12 w-full text-base" onClick={() => setOpen(false)}>Ir al CRM</Button>
      </div>
    </div>
  );
}
