"use client";

import React from "react";
import { RentalsView } from "./modules/RentalsView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider } from "./inmobiliaria-context";

function RentalsClientInner() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <RentalsView />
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
