"use client";

import { useState } from "react";
import { CalendarDays, Network } from "lucide-react";
import { AgendaInmobiliariaClient } from "./agenda-client";
import { BookingsClient } from "@/components/bookings/bookings-client";

export function BookingTabsClient() {
  const [activeTab, setActiveTab] = useState<"inmobiliaria" | "conectores">("inmobiliaria");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 overflow-x-auto pb-1">
        <div className="ui-tab-list" role="tablist" aria-label="Tipo de agenda">
          <button
            type="button"
            role="tab"
            id="agenda-inmobiliaria-tab"
            aria-controls="agenda-inmobiliaria-panel"
            aria-selected={activeTab === "inmobiliaria"}
            onClick={() => setActiveTab("inmobiliaria")}
            className="ui-tab"
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            Agenda y Visitas a Propiedades
          </button>
          <button
            type="button"
            role="tab"
            id="agenda-conectores-tab"
            aria-controls="agenda-conectores-panel"
            aria-selected={activeTab === "conectores"}
            onClick={() => setActiveTab("conectores")}
            className="ui-tab"
          >
            <Network className="h-3.5 w-3.5" aria-hidden="true" />
            Conectores de Calendario
          </button>
        </div>
      </div>

      {activeTab === "inmobiliaria" ? (
        <div
          id="agenda-inmobiliaria-panel"
          role="tabpanel"
          aria-labelledby="agenda-inmobiliaria-tab"
          className="flex min-h-0 flex-1 flex-col"
        >
          <AgendaInmobiliariaClient />
        </div>
      ) : (
        <div
          id="agenda-conectores-panel"
          role="tabpanel"
          aria-labelledby="agenda-conectores-tab"
          className="flex min-h-0 flex-1 flex-col"
        >
          <BookingsClient />
        </div>
      )}
    </div>
  );
}

