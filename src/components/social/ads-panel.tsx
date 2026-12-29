"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { CampaignExplorer } from "@/components/dashboard/campaign-explorer";
import { buttonVariants } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { cn } from "@/lib/utils";

const PERIODS = [{ value: "7d", label: "7 días" }, { value: "30d", label: "30 días" }, { value: "90d", label: "90 días" }, { value: "1y", label: "1 año" }];

/** Campañas de paga: aquí se ven los resultados; crearlas y pagarlas es en Meta. */
export function AdsPanel() {
  const [period, setPeriod] = useState("30d");
  return (
    <section aria-label="Anuncios de paga" data-ads-panel className="content-in space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full text-sm sm:w-48"><p className="mb-1">Periodo</p><ChoiceField label="Periodo" value={period} onChange={setPeriod} options={PERIODS} /></div>
        <a href="https://adsmanager.facebook.com/" target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "outline" }), "max-md:h-11 max-md:w-full")}><ExternalLink className="h-4 w-4" aria-hidden />Crear o pagar en Meta</a>
      </div>
      <p className="text-sm text-text-2">Aquí ves cuánto gastaste y qué resultados dio cada campaña. Crear anuncios y poner dinero se hace en Meta; el CRM no gasta por ti.</p>
      <CampaignExplorer period={period} />
    </section>
  );
}
