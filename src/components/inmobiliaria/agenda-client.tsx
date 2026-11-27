"use client";

import React from "react";
import { AgendaView } from "./modules/AgendaView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function AgendaClientInner() {
  const {
    visits,
    properties,
    leads,
    advisors,
    activeRole,
    activeAdvisorId,
    onUpdateVisitStatus,
    onCreateVisit,
  } = useInmobiliaria();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <AgendaView
        visits={visits}
        properties={properties}
        leads={leads}
        advisors={advisors}
        activeRole={activeRole}
        activeAdvisorId={activeAdvisorId}
        onUpdateVisitStatus={onUpdateVisitStatus}
        onCreateVisit={onCreateVisit}
      />
    </div>
  );
}

export function AgendaInmobiliariaClient() {
  return (
    <InmobiliariaProvider>
      <AgendaClientInner />
    </InmobiliariaProvider>
  );
}

