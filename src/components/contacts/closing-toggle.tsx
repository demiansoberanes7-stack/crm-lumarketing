"use client";

import { useState } from "react";
import { Check, Handshake } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Un toque lo marca como cierre y otro lo quita. Es lo que cuentan el Dashboard y los reportes. */
export function ClosingToggle({ name, closedAt, onChange }: { name: string; closedAt: string | null; onChange: (closed: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const closed = closedAt !== null;
  async function toggle() {
    setBusy(true);
    setError("");
    try { await onChange(!closed); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar. Inténtalo de nuevo."); }
    setBusy(false);
  }
  return (
    <section className="form-dialog-section mt-4" data-contact-closing aria-label="Cierre">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-semibold"><Handshake className="h-5 w-5 shrink-0" aria-hidden />Cierre</p>
          <p className="mt-0.5 text-sm text-text-2">{closed ? `Marcado el ${new Date(closedAt).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}. Cuenta en Cierres del Dashboard.` : "Márcalo cuando se concrete la operación."}</p>
        </div>
        <Button type="button" variant={closed ? "default" : "outline"} className="min-h-11 max-sm:w-full" aria-pressed={closed} aria-label={closed ? `Quitar el cierre de ${name}` : `Marcar cierre de ${name}`} disabled={busy} onClick={() => void toggle()}>
          {closed ? <Check className="h-4 w-4" aria-hidden /> : null}{busy ? "Guardando…" : closed ? "Es un cierre" : "Marcar cierre"}
        </Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger-text">{error}</p>}
    </section>
  );
}
