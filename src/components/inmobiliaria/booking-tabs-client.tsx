"use client";

import React, { useState } from "react";
import { CalendarDays, Network } from "lucide-react";
import { AgendaInmobiliariaClient } from "./agenda-client";
import { BookingsClient } from "@/components/bookings/bookings-client";

export function BookingTabsClient() {
  const [activeTab, setActiveTab] = useState<"inmobiliaria" | "conectores">("inmobiliaria");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex items-center justify-between border-b pb-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab("inmobiliaria")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "inmobiliaria"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Agenda y Visitas a Propiedades
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("conectores")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "conectores"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            Conectores de Calendario
          </button>
        </div>
      </div>

      {activeTab === "inmobiliaria" ? (
        <AgendaInmobiliariaClient />
      ) : (
        <BookingsClient />
      )}
    </div>
  );
}

