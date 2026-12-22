"use client";

import React from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInmobiliaria } from "./inmobiliaria-context";

export function InmobiliariaBanner() {
  const {
    activeRole,
    activeAdvisor,
    advisors,
    sessionReady,
    onResetDemo,
  } = useInmobiliaria();

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-subtle p-3 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-brand-text" />
        <span className="font-semibold text-foreground">Sesión autenticada</span>
        <span className="text-text-4" aria-hidden="true">·</span>
        <span className="truncate text-text-2">
          {sessionReady ? activeAdvisor.name : "Verificando acceso"}
          {sessionReady ? ` (${activeRole})` : ""}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span className="hidden text-text-3 sm:inline">
          {advisors.length} {advisors.length === 1 ? "miembro" : "miembros"} en el negocio
        </span>
        <Button
          type="button"
          onClick={onResetDemo}
          title="Recargar datos desde PostgreSQL"
          variant="outline"
          size="sm"
          disabled={!sessionReady}
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Recargar
        </Button>
      </div>
    </div>
  );
}
