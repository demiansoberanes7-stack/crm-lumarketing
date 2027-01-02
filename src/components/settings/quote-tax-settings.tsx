"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { TAX_RATE } from "@/lib/business-settings";

/** Prender o apagar el IVA de las cotizaciones nuevas. Se guarda al tocarlo. */
export function QuoteTaxSettings({ initial }: { initial: boolean }) {
  const router = useRouter();
  const [charge, setCharge] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  async function toggle() {
    const next = !charge;
    setCharge(next);
    setSaving(true);
    setMessage(null);
    const res = await fetch("/api/settings/business", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chargeTax: next }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      setCharge(!next);
      setMessage({ error: true, text: "No se pudo guardar. Inténtalo de nuevo." });
      return;
    }
    setMessage({ error: false, text: "Guardado." });
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>IVA en las cotizaciones</CardTitle>
        <CardDescription>Vale para las cotizaciones nuevas, las hagas tú o la IA. Las que ya existen no cambian.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex min-h-11 items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Cobrar IVA</p>
            <p className="text-sm text-muted-foreground">{charge ? `Se suma el ${TAX_RATE}% al total.` : "El total va sin IVA."}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={charge}
            aria-label="Cobrar IVA"
            disabled={saving}
            onClick={() => void toggle()}
            className={cn(
              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 after:content-['']",
              charge ? "bg-brand" : "bg-border-strong"
            )}
          >
            <span className={cn("h-4 w-4 rounded-full bg-knob shadow-sm transition-transform", charge ? "translate-x-4" : "translate-x-0")} />
          </button>
        </div>
        <p className="text-sm text-muted-foreground">En cada cotización se puede cambiar. La IA también lo cambia si el cliente lo pide o si se lo indicas en sus instrucciones.</p>
        {message && <p role={message.error ? "alert" : "status"} className={cn("text-sm", message.error ? "text-destructive" : "text-success-text")}>{message.text}</p>}
      </CardContent>
    </Card>
  );
}
