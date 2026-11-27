"use client";

import React from "react";
import { RentalsView } from "./modules/RentalsView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function RentalsClientInner() {
  const {
    contracts,
    payments,
    properties,
    activeRole,
    activeAdvisorId,
    onMarkPaymentPaid,
  } = useInmobiliaria();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <RentalsView
        contracts={contracts}
        payments={payments}
        properties={properties}
        activeRole={activeRole}
        activeAdvisorId={activeAdvisorId}
        onMarkPaymentPaid={onMarkPaymentPaid}
      />
    </div>
  );
}

export function RentalsClient() {
  return (
    <InmobiliariaProvider>
      <RentalsClientInner />
    </InmobiliariaProvider>
  );
}

