"use client";

import React from "react";
import { useRouter } from "next/navigation";
import type { Property } from "@/types/crm";
import { DashboardView } from "./modules/DashboardView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function DashboardInmobiliarioInner() {
  const router = useRouter();
  const {
    activeRole,
    activeAdvisor,
    advisors,
    properties,
    leads,
    visits,
    contracts,
    charges: payments,
    setSelectedProperty,
  } = useInmobiliaria();

  const handleNavigate = (module: string) => {
    switch (module) {
      case "propiedades":
        router.push("/properties");
        break;
      case "prospectos":
        router.push("/pipeline");
        break;
      case "agenda":
        router.push("/bookings");
        break;
      case "rentas":
        router.push("/rentals");
        break;
      case "expedientes":
        router.push("/expedientes");
        break;
      case "mensajeria":
        router.push("/inbox");
        break;
      case "reportes":
        router.push("/reports");
        break;
      case "roles":
        router.push("/settings/roles");
        break;
      default:
        break;
    }
  };

  const handleSelectProperty = (prop: Property) => {
    setSelectedProperty(prop);
    router.push("/properties");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <DashboardView
        activeRole={activeRole}
        activeAdvisor={activeAdvisor}
        advisors={advisors}
        properties={properties}
        leads={leads}
        visits={visits}
        contracts={contracts}
        payments={payments}
        onNavigate={handleNavigate}
        onSelectProperty={handleSelectProperty}
      />
    </div>
  );
}

export function DashboardInmobiliario() {
  return (
    <InmobiliariaProvider>
      <DashboardInmobiliarioInner />
    </InmobiliariaProvider>
  );
}
