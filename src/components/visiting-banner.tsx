"use client";

import { useState } from "react";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { switchBusiness } from "@/components/switch-business";

/** Siempre a la vista: lo que se edite aquí es de otro negocio. */
export function VisitingBanner({ businessName }: { businessName: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section aria-label="Negocio que estás viendo" data-visiting-business className="flex shrink-0 flex-wrap items-center gap-2 border-b border-warning-soft bg-warning-tint px-3 py-1 text-sm text-warning-text">
      <Building2 className="h-4 w-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 truncate">Estás dentro de <strong>{businessName}</strong></p>
      <Button size="sm" variant="outline" className="min-h-11 md:min-h-8" disabled={busy} onClick={async () => { setBusy(true); setError(await switchBusiness(null)); setBusy(false); }}>
        {busy ? "Saliendo…" : "Volver a mi negocio"}
      </Button>
      {error && <p role="alert" className="w-full pb-1 text-xs">{error}</p>}
    </section>
  );
}
